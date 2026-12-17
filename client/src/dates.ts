/** First and last moment of a month, `offset` months from now, in local time */
export function monthRange(offset: number) {
  const today = new Date();
  const first = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 23, 59, 59);
  return { first, last };
}

export const formatMonth = (date: Date) =>
  date.toLocaleDateString("sv-SE", { month: "long", year: "numeric" });

const dueFormat = new Intl.DateTimeFormat("sv-SE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export const formatDue = (iso: string) => dueFormat.format(new Date(iso));

export const formatTimeLeft = (seconds: number) =>
  `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min ${seconds % 60} s`;

const dueLongFormat = new Intl.DateTimeFormat("sv-SE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export const formatDueLong = (iso: string) => dueLongFormat.format(new Date(iso));

/** Months from now to the month of a date: 0 is this month */
export function offsetOfDate(iso: string): number {
  const date = new Date(iso);
  const today = new Date();
  return (date.getFullYear() - today.getFullYear()) * 12 + date.getMonth() - today.getMonth();
}

/** "2026-12" for the month `offset` months from now. Undefined for this month, so the address stays short. */
export function monthParam(offset: number): string | undefined {
  if (offset === 0) return undefined;
  const { first } = monthRange(offset);
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}`;
}

/** The reverse of monthParam: months from now for "2026-12". 0 when missing. */
export function offsetFromMonthParam(month: string | undefined): number {
  const match = /^(\d{4})-(\d{2})$/.exec(month ?? "");
  if (!match) return 0;
  const today = new Date();
  return (Number(match[1]) - today.getFullYear()) * 12 + (Number(match[2]) - 1 - today.getMonth());
}

/** Midnight at the start of today, local time */
export function startOfToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export const isOverdue = (dueDate: string | null) => dueDate !== null && new Date(dueDate) < new Date();

const pad2 = (n: number) => String(n).padStart(2, "0");

/** The local date of an ISO 8601 time, as the value of a date input: "2026-12-24". "" for none. */
export function dateInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** The last second of a local date ("2026-12-24") as an ISO 8601 time: where something that ends on that day ends */
export function endOfDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day, 23, 59, 59).toISOString();
}
