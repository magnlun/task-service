import { Temporal } from "temporal-polyfill";

/*
 * All date handling goes through Temporal. The server speaks ISO 8601 instants ("2026-12-24T09:00:00Z");
 * the user sees and types wall-clock times in their own time zone.
 */

const zone = () => Temporal.Now.timeZoneId();
const thisMonth = () => Temporal.Now.plainDateISO().toPlainYearMonth();

/** An ISO 8601 time as the user's local wall-clock time */
const local = (iso: string) => Temporal.Instant.from(iso).toZonedDateTimeISO(zone());

/** A ZonedDateTime as an ISO 8601 instant for the server */
const toIso = (time: Temporal.ZonedDateTime) => time.toInstant().toString();

/** Months from `from` to `to`: 0 for the same month */
const monthsBetween = (from: Temporal.PlainYearMonth, to: { year: number; month: number }) =>
  (to.year - from.year) * 12 + (to.month - from.month);

/** A month `offset` months from now, from its first moment to its last second, in local time */
export function monthRange(offset: number) {
  const month = thisMonth().add({ months: offset });
  const first = month.toPlainDate({ day: 1 }).toZonedDateTime(zone());
  const last = month
    .toPlainDate({ day: month.daysInMonth })
    .toZonedDateTime({ timeZone: zone(), plainTime: Temporal.PlainTime.from("23:59:59") });
  return { month, start: toIso(first), end: toIso(last) };
}

/** From the start of today to `months` months later, as ISO 8601 instants */
export function rangeFromToday(months: number) {
  const start = Temporal.Now.zonedDateTimeISO().startOfDay();
  return { start: toIso(start), end: toIso(start.add({ months })) };
}

/** "december 2026" */
export const formatMonth = (month: Temporal.PlainYearMonth) =>
  // A PlainYearMonth can only be formatted in the locale's own calendar, a PlainDate in any
  month.toPlainDate({ day: 1 }).toLocaleString("sv-SE", { month: "long", year: "numeric" });

export const formatDue = (iso: string) =>
  local(iso).toLocaleString("sv-SE", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export const formatDueLong = (iso: string) =>
  local(iso).toLocaleString("sv-SE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** "14:03:27", the local time now */
export const formatNow = () => Temporal.Now.plainTimeISO().toLocaleString("sv-SE");

export const formatTimeLeft = (seconds: number) =>
  `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min ${seconds % 60} s`;

/** Months from now to the month of a date: 0 is this month */
export const offsetOfDate = (iso: string): number => monthsBetween(thisMonth(), local(iso));

/** "2026-12" for the month `offset` months from now. Undefined for this month, so the address stays short. */
export function monthParam(offset: number): string | undefined {
  if (offset === 0) return undefined;
  return thisMonth().add({ months: offset }).toString();
}

/** The reverse of monthParam: months from now for "2026-12". 0 when missing. */
export function offsetFromMonthParam(month: string | undefined): number {
  const match = /^(\d{4})-(\d{2})$/.exec(month ?? "");
  if (!match) return 0;
  return monthsBetween(thisMonth(), { year: Number(match[1]), month: Number(match[2]) });
}

/** Orders two ISO 8601 times, for sort */
export const compareTimes = (a: string, b: string) =>
  Temporal.Instant.compare(Temporal.Instant.from(a), Temporal.Instant.from(b));

export const isOverdue = (dueDate: string | null) =>
  dueDate !== null && Temporal.Instant.compare(Temporal.Instant.from(dueDate), Temporal.Now.instant()) < 0;

/** Milliseconds since the epoch, now: for timers */
export const nowMs = () => Temporal.Now.instant().epochMilliseconds;

/** The local date of an ISO 8601 time, as the value of a date input: "2026-12-24". "" for none. */
export function dateInputValue(iso: string | null): string {
  return iso ? local(iso).toPlainDate().toString() : "";
}

/** The last second of a local date ("2026-12-24") as an ISO 8601 time: where something that ends on that day ends */
export function endOfDay(date: string): string {
  return toIso(
    Temporal.PlainDate.from(date).toZonedDateTime({
      timeZone: zone(),
      plainTime: Temporal.PlainTime.from("23:59:59"),
    }),
  );
}

/** The local time of an ISO 8601 time, as the value of a datetime-local input: "2026-12-24T10:00". "" for none. */
export function dateTimeInputValue(iso: string | null): string {
  return iso ? local(iso).toPlainDateTime().toString({ smallestUnit: "minute" }) : "";
}

/** The reverse of dateTimeInputValue: the text is a wall-clock time in the user's time zone */
export const fromDateTimeInput = (text: string): string =>
  toIso(Temporal.PlainDateTime.from(text).toZonedDateTime(zone()));
