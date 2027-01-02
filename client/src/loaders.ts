import { api, errorText } from "./api";
import { monthRange, offsetFromMonthParam, rangeFromToday } from "./dates";
import { providers } from "./providers";
import { cachedGet, invalidateCache, queryClient } from "./queries";
import { currentToken } from "./session";
import { FLOW_MONTHS, parseTask } from "./tasks/task-data";
import type { Account, Group, GroupTasksResponse, Member, Settings, TaskData } from "./types";

/*
 * What the routes load (see router.tsx). A loader never throws: what could not be fetched is null and error says why,
 * so a page that is open keeps what it shows (see useLoaded) instead of being replaced by an error.
 * What is fetched is cached as the server sent it (see queries.ts) and converted here.
 */

export interface Loaded<T> {
  data: T | null;
  error: string;
}

/** Converts an answer only once, so data that has not changed stays the same object for the view */
function once<A extends object, B>(convert: (answer: A) => B) {
  const done = new WeakMap<A, B>();
  return ({ data, error }: Loaded<A>): Loaded<B> => {
    if (data === null) return { data: null, error };
    try {
      if (!done.has(data)) done.set(data, convert(data));
      return { data: done.get(data)!, error };
    } catch (err) {
      return { data: null, error: errorText(err) };
    }
  };
}

/** In the order of the Swedish alphabet, whoever changed the list: the server or a live event */
export const sortGroups = (groups: Group[]) => [...groups].sort((a, b) => a.name.localeCompare(b.name, "sv"));

const toGroups = once(sortGroups);
const toUsernames = once((answer: { members: Member[] }) => answer.members.map((m) => m.username));
const toTasks = once((answer: GroupTasksResponse) => answer.tasks.map(parseTask));

/** What every page needs when logged in. token: whose it is, since another user can log in without a page load. */
export interface AppData {
  token: string;
  groups: Loaded<Group[]>;
  settings: Loaded<Settings>;
}

/** null when logged out: Root then shows the login page, and loads this again after the login */
export async function loadApp(): Promise<AppData | null> {
  const token = currentToken();
  if (token === null) {
    queryClient.clear(); // logged out: don't keep the user's data in the browser
    return null;
  }
  const [groups, settings] = await Promise.all([
    cachedGet<Group[]>("/api/groups/", token).then(toGroups),
    cachedGet<Settings>("/api/settings/", token),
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

  async function tasks(token: string): Promise<Loaded<TaskData[]>> {
    try {
      const flow = (await app)?.settings.data?.defaultView === "flow";
      const { start, end } = flow ? rangeFromToday(FLOW_MONTHS) : monthRange(offsetFromMonthParam(month));
      const query = new URLSearchParams({ start, end });
      if (flow) query.set("overdue", "1"); // one-off tasks that are past due and not done
      const path = `/api/groups/${groupId}/tasks/`;
      // The flow's dates move every day: cached without them, so there is something to show on a new day too
      return toTasks(await cachedGet<GroupTasksResponse>(`${path}?${query}`, token, flow ? `${path}?flow` : undefined));
    } catch (err) {
      return { data: null, error: errorText(err) };
    }
  }

  const [members, loadedTasks] = await Promise.all([
    cachedGet<{ members: Member[] }>(`/api/groups/${groupId}/members/`, token).then(toUsernames),
    tasks(token),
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
      if (credential) {
        await linkIdentity(token, provider.id, credential);
        invalidateCache((path) => path === "/api/account/");
      }
    } catch (err) {
      linkError = errorText(err);
    }
  }
  const account = await cachedGet<Account>("/api/account/", token);
  return { data: account.data, error: account.error || linkError };
}