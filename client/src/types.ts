import type { Temporal } from "temporal-polyfill";

/** Every WebSocket message. P is the payload type, T the literal message type(s). */
export interface Envelope<P = Record<string, unknown>, T extends string = string> {
    type: T;
    id: string;
    replyTo: string | null;
    payload: P;
}

export interface Group {
    id: string;
    name: string;
}

export interface SessionPayload {
    sessionExpiresAt: string;
    expiresIn: number;
}

export interface GroupAckPayload {
    groupId: string;
}

export interface ErrorPayload {
    code: string;
}

export interface TaskData {
    id: string;
    title: string;
    status: "todo" | "done";
    dueDate: Temporal.Instant | null;
    seriesId: string | null;
    occurrenceAt: string | null;
    isCancelled: boolean;
    groupId: string | null;
    assignee: string | null;
    /** The recurrence rule of the series, if the task belongs to one */
    rrule: string | null;
    seriesEndsAt: Temporal.Instant | null;
    /** The steps of this task, in order. A calculated occurrence of a series has none until one is added. */
    subtasks: SubtaskData[];
}

/** A task as the server sends it, with its times as ISO 8601 strings. parseTask makes a TaskData of it. */
export type TaskJson = Omit<TaskData, "dueDate" | "seriesEndsAt"> & {
    dueDate: string | null;
    seriesEndsAt: string | null;
};

export interface SubtaskData {
    id: string;
    title: string;
    done: boolean;
    /** Who does it: a member's username, or null */
    assignee: string | null;
}

export interface SeriesData {
    id: string;
    title: string;
    rrule: string;
    startsAt: string;
    endsAt: string | null;
    groupId: string | null;
}

export type GroupTaskEvent = Envelope<
    /** reverted: a changed occurrence of a series is back to the defaults, which are not in data */
    { groupId: string; data: TaskJson & { reverted?: boolean }; actor: string | null },
    "group.task.created" | "group.task.updated" | "group.task.deleted"
>;
export type GroupSeriesEvent = Envelope<
    { groupId: string; data: SeriesData; actor: string | null },
    "group.series.created" | "group.series.updated" | "group.series.deleted"
>;
export type GroupDeletedEvent = Envelope<{
    groupId: string;
    data: { id: string };
    actor: string | null
}, "group.deleted">;
/** The group was renamed */
export type GroupUpdatedEvent = Envelope<{
    groupId: string;
    data: { id: string; name: string };
    actor: string | null
}, "group.updated">;
export type GroupEvent = GroupTaskEvent | GroupSeriesEvent | GroupDeletedEvent | GroupUpdatedEvent;

/** The user created a group, in this window or another one */
export type GroupCreatedMessage = Envelope<{ groupId: string; name: string }, "group.created">;
/** The user is no longer a member: left the group, in this window or another one, or was removed from it */
export type GroupLeftMessage = Envelope<{ groupId: string }, "group.left">;
export type GroupInvitedMessage = Envelope<{ groupId: string; name: string; invitedBy: string }, "group.invited">;

/** The messages the client handles. Other types may arrive and are only logged. */
export type ServerMessage =
    | Envelope<SessionPayload, "pong">
    | Envelope<GroupAckPayload, "group.subscribe.ok" | "group.unsubscribe.ok">
    | Envelope<ErrorPayload, "error">
    | Envelope<SessionPayload, "session.renewed">
    | Envelope<SessionPayload & { isAdmin: boolean; notifyGroupIds: string[] }, "auth.ok">
    | Envelope<{ groupId: string; on: boolean }, "notify.changed">
    | GroupCreatedMessage
    | GroupLeftMessage
    | GroupInvitedMessage
    | GroupEvent;

export interface GroupTasksResponse {
    start: string;
    end: string;
    tasks: TaskJson[];
}

export interface Member {
    username: string;
}

export interface Account {
    username: string;
    email: string;
    /** A new address that is used once the link mailed to it is opened. "" if none. */
    pendingEmail: string;
    hasPassword: boolean;
    identities: string[];
}

export type SessionLength = "12h" | "1d" | "7d" | "30d";

/** The user's own settings (GET and PATCH /api/settings/) */
export interface Settings {
    sessionLength: SessionLength;
    defaultView: "month" | "flow";
    showDone: boolean;
    notifyByDefault: boolean;
}

export interface RepeatInterval {
    interval: number;
    unit: "days" | "months";
}

export type Scope = "this" | "future" | "all";
