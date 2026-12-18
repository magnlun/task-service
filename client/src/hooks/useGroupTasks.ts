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

  const reload = () => setReloads((n) => n + 1);
  const taskUrl = (task: TaskData) => `/api/groups/${groupId}/tasks/${task.id}/`;
  // seriesId and occurrenceAt identify an occurrence of a recurring task
  const slot = (task: TaskData) => ({ seriesId: task.seriesId, occurrenceAt: task.occurrenceAt });

  const replace = (id: string, change: (task: TaskData) => TaskData) =>
    setTasks((list) => list?.map((t) => (t.id === id ? change(t) : t)) ?? null);

  /**
   * Sends a request. If it succeeds the error is cleared and done() gets the answer; if not, undo() takes back
   * what was shown before the answer came, and the error is shown. Resolves to true if it succeeded.
   */
  async function send<T>(request: () => Promise<T>, done: (answer: T) => void, undo?: () => void): Promise<boolean> {
    try {
      done(await request());
      setError("");
      return true;
    } catch (err) {
      undo?.();
      setError(errorText(err));
      return false;
    }
  }

  async function makeRecurring(task: TaskData, every: RepeatInterval, endsAt: string | null): Promise<TaskData | null> {
    let first: TaskData | null = null;
    await send(
      () => api<{ task: TaskData }>(`${taskUrl(task)}repeat/`, { token, method: "POST", body: { ...every, endsAt } }),
      (saved) => {
        first = saved.task;
        replace(task.id, () => saved.task); // so it stays open and in place while the list is fetched again
        reload(); // the next occurrences
      },
    );
    return first;
  }

  /** The change shows at once; it is undone if the server says no. Resolves to true if it was saved. */
  function update(task: TaskData, changes: TaskChanges): Promise<boolean> {
    replace(task.id, (t) => ({ ...t, ...changes }));
    return send(
      () => api<TaskData>(taskUrl(task), { token, method: "PATCH", body: { ...changes, ...slot(task) } }),
      (saved) => {
        replace(task.id, () => saved);
        // A new date can move the task to another place in the list, or another month
        if (changes.dueDate !== undefined) reload();
      },
      () => replace(task.id, () => task),
    );
  }

  function setSeriesEnd(task: TaskData, endsAt: string | null): Promise<boolean> {
    const before = tasks;
    setTasks((list) => list?.map((t) => (t.seriesId === task.seriesId ? { ...t, seriesEndsAt: endsAt } : t)) ?? null);
    return send(
      () => api(`/api/groups/${groupId}/series/${task.seriesId}/`, { token, method: "PATCH", body: { endsAt } }),
      reload, // the occurrences after the end are gone
      () => setTasks(before),
    );
  }

  /**
   * Change assignee or due date of an occurrence for "future" or "all" tasks in its series. Nothing is shown before the server has
   * answered, since the series can change a lot. The task can get a new id: resolves to the saved task, or null if the server said no.
   */
  async function updateSeries(task: TaskData, changes: TaskChanges, scope: Scope): Promise<TaskData | null> {
    let result: TaskData | null = null;
    await send(
      () => api<TaskData>(taskUrl(task), { token, method: "PATCH", body: { ...changes, scope, ...slot(task) } }),
      (saved) => {
        result = saved;
        replace(task.id, () => saved); // stays open while the list is fetched again
        reload();
      },
    );
    return result;
  }

  /** Delete a task. For a task in a series, scope says how far it reaches. Resolves to true if it was deleted. */
  function remove(task: TaskData, scope?: Scope): Promise<boolean> {
    const query = new URLSearchParams();
    if (task.seriesId && task.occurrenceAt) {
      query.set("seriesId", task.seriesId);
      query.set("occurrenceAt", task.occurrenceAt);
      query.set("scope", scope ?? "this");
    }
    return send(
      () => api(`${taskUrl(task)}?${query}`, { token, method: "DELETE" }),
      () => {
        setTasks((list) => list?.filter((t) => t.id !== task.id) ?? null);
        reload(); // the later occurrences may be gone too
      },
    );
  }

  const toggleDone = (task: TaskData) => update(task, { status: task.status === "done" ? "todo" : "done" });

  /** Add a subtask last. Waits for the server, which gives it its id. Resolves to true if it was saved. */
  const addSubtask = (task: TaskData, title: string) =>
    send(
      // An occurrence of a recurring task is stored by this, and keeps its id
      () => api<TaskData>(`${taskUrl(task)}subtasks/`, { token, method: "POST", body: { title, ...slot(task) } }),
      (saved) => replace(task.id, () => saved),
    );

  /** Shows the subtasks at once, like update(), and sends the request. Undone if the server says no. */
  function changeSubtasks(task: TaskData, shown: SubtaskData[], request: () => Promise<TaskData>) {
    replace(task.id, (t) => ({ ...t, subtasks: shown }));
    return send(
      request,
      (saved) => replace(task.id, () => saved),
      () => replace(task.id, (t) => ({ ...t, subtasks: task.subtasks })),
    );
  }

  const subtaskUrl = (task: TaskData, subtask: SubtaskData) => `${taskUrl(task)}subtasks/${subtask.id}/`;

  const updateSubtask = (task: TaskData, subtask: SubtaskData, changes: SubtaskChanges) =>
    changeSubtasks(
      task,
      task.subtasks.map((s) => (s.id === subtask.id ? { ...s, ...changes } : s)),
      () => api<TaskData>(subtaskUrl(task, subtask), { token, method: "PATCH", body: changes }),
    );

  const removeSubtask = (task: TaskData, subtask: SubtaskData) =>
    changeSubtasks(
      task,
      task.subtasks.filter((s) => s.id !== subtask.id),
      () => api<TaskData>(subtaskUrl(task, subtask), { token, method: "DELETE" }),
    );

  return {
    tasks, error, toggleDone, update, updateSeries, remove, makeRecurring, setSeriesEnd,
    addSubtask, updateSubtask, removeSubtask,
  };
}
