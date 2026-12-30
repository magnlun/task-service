import { api, errorText } from "./api";
import { monthRange, offsetFromMonthParam, rangeFromToday } from "./dates";
import { providers } from "./providers";
import { currentToken } from "./session";
import { FLOW_MONTHS, parseTask } from "./tasks/task-data";
import type { Account, Group, GroupTasksResponse, Member, Settings, TaskData } from "./types";

/*
 * What the routes load (see router.tsx). A loader never throws: what could not be fetched is null and error says why,
 * so a page that is open keeps what it shows (see useLoaded) instead of being replaced by an error.
 */

export interface Loaded<T> {
  data: T | null;
  error: string;
}

async function attempt<T>(request: Promise<T>): Promise<Loaded<T>> {
  try {
    return { data: await request, error: "" };
  } catch (err) {
    return { data: null, error: errorText(err) };
  }
}

/** In the order of the Swedish alphabet, whoever changed the list: the server or a live event */
export const sortGroups = (groups: Group[]) => [...groups].sort((a, b) => a.name.localeCompare(b.name, "sv"));

/** What every page needs when logged in. token: whose it is, since another user can log in without a page load. */
export interface AppData {
  token: string;
  groups: Loaded<Group[]>;
  settings: Loaded<Settings>;
}

/** null when logged out: Root then shows the login page, and loads this again after the login */
export async function loadApp(): Promise<AppData | null> {
  const token = currentToken();
  if (token === null) return null;
  const [groups, settings] = await Promise.all([
    attempt(api<Group[]>("/api/groups/", { token }).then(sortGroups)),
    attempt(api<Settings>("/api/settings/", { token })),
  ]);
  return { token, groups, settings };
}

export interface GroupData {
  members: Loaded<string[]>;
  tasks: Loaded<TaskData[]>;
}

/**
 * The members, and the tasks of the view the user has chosen: a month (?month=2026-12, or this month), or the flow,
 * which is today and on, plus what is overdue. Recurring tasks are expanded by the server.
 */
export async function loadGroup(groupId: string, month: string | undefined, app: Promise<AppData | null | undefined>): Promise<GroupData | null> {
  const token = currentToken();
  if (token === null) return null;

  async function tasks() {
    const flow = (await app)?.settings.data?.defaultView === "flow";
    const { start, end } = flow ? rangeFromToday(FLOW_MONTHS) : monthRange(offsetFromMonthParam(month));
    const query = new URLSearchParams({ start, end });
    if (flow) query.set("overdue", "1"); // one-off tasks that are past due and not done
    const answer = await api<GroupTasksResponse>(`/api/groups/${groupId}/tasks/?${query}`, { token: token! });
    return answer.tasks.map(parseTask);
  }

  const [members, loadedTasks] = await Promise.all([
    attempt(api<{ members: Member[] }>(`/api/groups/${groupId}/members/`, { token }).then((res) => res.members.map((m) => m.username))),
    attempt(tasks()),
  ]);
  return { members, tasks: loadedTasks };
}

export const linkIdentity = (token: string, providerId: string, credential: string) =>
  api<Account>(`/api/account/identities/${providerId}/`, { token, method: "POST", body: { credential } });

export async function loadAccount(): Promise<Loaded<Account> | null> {
  const token = currentToken();
  if (token === null) return null;
  // Back from a service that was opened in this window: link it first, so the account below has it.
  // returned() gives its answer only once, so loading again does not link again.
  let linkError = "";
  for (const provider of providers) {
    try {
      const credential = await provider.returned?.("link");
      if (credential) await linkIdentity(token, provider.id, credential);
    } catch (err) {
      linkError = errorText(err);
    }
  }
  const account = await attempt(api<Account>("/api/account/", { token }));
  return { data: account.data, error: account.error || linkError };
}
