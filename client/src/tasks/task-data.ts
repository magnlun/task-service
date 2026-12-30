import { parseTime } from "../dates";
import type { TaskData, TaskJson } from "../types";

/** How far ahead the flow view looks */
export const FLOW_MONTHS = 3;
export const FLOW_MAX_TASKS = 50;

/** A task from the server, with its times parsed */
export const parseTask = (json: TaskJson): TaskData => ({
  ...json,
  dueDate: parseTime(json.dueDate),
  seriesEndsAt: parseTime(json.seriesEndsAt),
});
