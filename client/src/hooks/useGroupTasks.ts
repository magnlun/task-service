import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { monthRange, startOfToday } from "../dates";
import type {GroupTasksResponse, RepeatInterval, Scope, SubtaskData, TaskData} from "../types";

/** What can be changed in a task. assignee is a username, null for nobody; dueDate is ISO 8601, null for none. */
export interface TaskChanges {
  status?: TaskData["status"];
  assignee?: string | null;
  dueDate?: string | null;
}

/** What can be changed in a subtask. assignee is a username, null for nobody. */
export type SubtaskChanges = Partial<Pick<SubtaskData, "title" | "done" | "assignee">>;

/** How far ahead the flow view looks */
export const FLOW_MONTHS = 3;
export const FLOW_MAX_TASKS = 50;

/** Which tasks to fetch: a month (offset: months from now, 0 is this month), or the flow: today and on, plus what is overdue */
export type TaskWindow = { flow: false; offset: number } | { flow: true };

/** One month of a group's tasks (recurring ones expanded), and ticking them off. */
export function useGroupTasks(token: string, groupId: string, refreshKey: number, range: TaskWindow) {
  const [tasks, setTasks] = useState<TaskData[] | null>(null);
  const [error, setError] = useState("");
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let stale = false; // ignore answers to requests that a newer one has replaced
    const query = new URLSearchParams();
    if (range.flow) {
      const start = startOfToday();
      query.set("start", start.toISOString());
      const end = new Date(start);
      end.setMonth(end.getMonth() + FLOW_MONTHS);
      query.set("end", end.toISOString());
      query.set("overdue", "1"); // one-off tasks that are past due and not done
    } else {
      const { first, last } = monthRange(range.offset);
      query.set("start", first.toISOString());
      query.set("end", last.toISOString());
    }
    api<GroupTasksResponse>(`/api/groups/${groupId}/tasks/?${query}`, { token })
      .then((data) => {
        if (stale) return;
        setTasks(data.tasks);
        setError("");
      })
      .catch((err) => !stale && setError(errorText(err)));
    return () => {
      stale = true;
    };
  }, [token, groupId, range.flow, range.flow ? 0 : range.offset, refreshKey, reloads]);

  async function makeRecurring(task: TaskData, every: RepeatInterval, endsAt: string | null): Promise<TaskData | null> {
    try {
      const saved = await api<{ task: TaskData }>(`/api/groups/${groupId}/tasks/${task.id}/repeat/`, {
        token,
        method: "POST",
        body: { ...every, endsAt },
      });
      replace(task.id, () => saved.task); // so it stays open and in place while the list is fetched again
      setError("");
      setReloads((n) => n + 1); // the next occurrences
      return saved.task;
    } catch (err) {
      setError(errorText(err));
      return null;
    }
  }

  const replace = (id: string, change: (task: TaskData) => TaskData) =>
    setTasks((list) => list?.map((t) => (t.id === id ? change(t) : t)) ?? null);

  /** The change shows at once; it is undone if the server says no. Resolves to true if it was saved. */
  async function update(task: TaskData, changes: TaskChanges): Promise<boolean> {
    replace(task.id, (t) => ({ ...t, ...changes }));
    try {
      const saved = await api<TaskData>(`/api/groups/${groupId}/tasks/${task.id}/`, {
        token,
        method: "PATCH",
        // seriesId and occurrenceAt identify an occurrence of a recurring task
        body: { ...changes, seriesId: task.seriesId, occurrenceAt: task.occurrenceAt },
      });
      replace(task.id, () => saved);
      setError("");
      // A new date can move the task to another place in the list, or another month
      if (changes.dueDate !== undefined) setReloads((n) => n + 1);
      return true;
    } catch (err) {
      replace(task.id, () => task);
      setError(errorText(err));
      return false;
    }
  }

  async function setSeriesEnd(task: TaskData, endsAt: string | null): Promise<boolean> {
    const before = tasks;
    setTasks((list) => list?.map((t) => (t.seriesId === task.seriesId ? { ...t, seriesEndsAt: endsAt } : t)) ?? null);
    try {
      await api(`/api/groups/${groupId}/series/${task.seriesId}/`, { token, method: "PATCH", body: { endsAt } });
      setError("");
      setReloads((n) => n + 1); // the occurrences after the end are gone
      return true;
    } catch (err) {
      setTasks(before);
      setError(errorText(err));
      return false;
    }
  }

  /**
   * Change assignee or due date of an occurrence for "future" or "all" tasks in its series. Nothing is shown before the server has
   * answered, since the series can change a lot. The task can get a new id: resolves to the saved task, or null if the server said no.
   */
  async function updateSeries(task: TaskData, changes: TaskChanges, scope: Scope): Promise<TaskData | null> {
    try {
      const saved = await api<TaskData>(`/api/groups/${groupId}/tasks/${task.id}/`, {
        token,
        method: "PATCH",
        body: { ...changes, scope, seriesId: task.seriesId, occurrenceAt: task.occurrenceAt },
      });
      replace(task.id, () => saved); // stays open while the list is fetched again
      setError("");
      setReloads((n) => n + 1);
      return saved;
    } catch (err) {
      setError(errorText(err));
      return null;
    }
  }

  /** Delete a task. For a task in a series, scope says how far it reaches. Resolves to true if it was deleted. */
  async function remove(task: TaskData, scope?: Scope): Promise<boolean> {
    const query = new URLSearchParams();
    if (task.seriesId && task.occurrenceAt) {
      query.set("seriesId", task.seriesId);
      query.set("occurrenceAt", task.occurrenceAt);
      query.set("scope", scope ?? "this");
    }
    try {
      await api(`/api/groups/${groupId}/tasks/${task.id}/?${query}`, { token, method: "DELETE" });
      setTasks((list) => list?.filter((t) => t.id !== task.id) ?? null);
      setError("");
      setReloads((n) => n + 1); // the later occurrences may be gone too
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  const subtasksUrl = (task: TaskData) => `/api/groups/${groupId}/tasks/${task.id}/subtasks/`;

  /** Add a subtask last. Waits for the server, which gives it its id. Resolves to true if it was saved. */
  async function addSubtask(task: TaskData, title: string): Promise<boolean> {
    try {
      const saved = await api<TaskData>(subtasksUrl(task), {
        token,
        method: "POST",
        // An occurrence of a recurring task is stored by this, and keeps its id
        body: { title, seriesId: task.seriesId, occurrenceAt: task.occurrenceAt },
      });
      replace(task.id, () => saved);
      setError("");
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  /** Optimistic, like update(): undone if the server says no */
  async function changeSubtasks(task: TaskData, shown: SubtaskData[], request: () => Promise<TaskData>) {
    replace(task.id, (t) => ({ ...t, subtasks: shown }));
    try {
      const saved = await request();
      replace(task.id, () => saved);
      setError("");
      return true;
    } catch (err) {
      replace(task.id, (t) => ({ ...t, subtasks: task.subtasks }));
      setError(errorText(err));
      return false;
    }
  }

  const updateSubtask = (task: TaskData, subtask: SubtaskData, changes: SubtaskChanges) =>
    changeSubtasks(
      task,
      task.subtasks.map((s) => (s.id === subtask.id ? { ...s, ...changes } : s)),
      () => api<TaskData>(`${subtasksUrl(task)}${subtask.id}/`, { token, method: "PATCH", body: changes }),
    );

  const removeSubtask = (task: TaskData, subtask: SubtaskData) =>
    changeSubtasks(
      task,
      task.subtasks.filter((s) => s.id !== subtask.id),
      () => api<TaskData>(`${subtasksUrl(task)}${subtask.id}/`, { token, method: "DELETE" }),
    );

  const toggleDone = (task: TaskData) => update(task, { status: task.status === "done" ? "todo" : "done" });

  return {
    tasks, error, toggleDone, update, updateSeries, remove, makeRecurring, setSeriesEnd,
    addSubtask, updateSubtask, removeSubtask,
  };
}
