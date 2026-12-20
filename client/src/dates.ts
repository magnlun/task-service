import { Temporal } from "temporal-polyfill";
import {TemporalTimezone} from "@base-ui/react/internals/temporal";

/*
 * All date handling goes through Temporal. A point in time is a Temporal.Instant; it goes to the server as an
 * ISO 8601 string ("2026-12-24T09:00:00Z") by itself, through toJSON. The user sees and types wall-clock times
 * in their own time zone.
 */
const zone = () => Temporal.Now.timeZoneId();

const thisMonth = () => Temporal.Now.plainDateISO().toPlainYearMonth();

/** A point in time as the user's local wall-clock time */
const local = (time: Temporal.Instant) => time.toZonedDateTimeISO(zone());

/** A ZonedDateTime as an ISO 8601 instant, for a query string */
const toIso = (time: Temporal.ZonedDateTime) => time.toInstant().toString();

/** A ZonedDateTime as an ISO 8601 instant, for a query string */
export const toInstant = (time: Temporal.PlainDateTime) => time.toZonedDateTime(zone())
    .toInstant();

/** Months from this month to `month`: 0 for this month */
const monthsFromNow = (month: Temporal.PlainYearMonth) =>
  thisMonth().until(month, { largestUnit: "months" }).months;

/** An ISO 8601 time from the server, or null */
export const parseTime = (iso: string | null) => (iso === null ? null : Temporal.Instant.from(iso));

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

export const formatDue = (time: Temporal.Instant) =>
  local(time).toLocaleString("sv-SE", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export const formatDueLong = (time: Temporal.Instant) =>
  local(time).toLocaleString("sv-SE", {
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

/** Months from now to the month of a point in time: 0 is this month */
export const offsetOfDate = (time: Temporal.Instant): number => monthsFromNow(local(time).toPlainDate().toPlainYearMonth());

/** "2026-12" for the month `offset` months from now. Undefined for this month, so the address stays short. */
export function monthParam(offset: number): string | undefined {
  if (offset === 0) return undefined;
  return thisMonth().add({ months: offset }).toString();
}

/** The reverse of monthParam: months from now for "2026-12". 0 when missing or not a month. */
export function offsetFromMonthParam(month: string | undefined): number {
  if (!month) return 0;
  try {
    return monthsFromNow(Temporal.PlainYearMonth.from(month, { overflow: "reject" }));
  } catch {
    return 0; // someone edited the address
  }
}

export const isOverdue = (dueDate: Temporal.Instant | null) =>
  dueDate !== null && Temporal.Instant.compare(dueDate, Temporal.Now.instant()) < 0;

/** Milliseconds since the epoch, now: for timers */
export const nowMs = () => Temporal.Now.instant().epochMilliseconds;

/** The local date of a point in time, as the value of a date input: "2026-12-24". "" for none. */
export function dateInputValue(time: Temporal.Instant | null): string {
  return time ? local(time).toPlainDate().toString() : "";
}

/** The last second of a local date ("2026-12-24"): where something that ends on that day ends */
export function endOfDay(date: string): Temporal.Instant {
  return Temporal.PlainDate.from(date)
    .toZonedDateTime({ timeZone: zone(), plainTime: Temporal.PlainTime.from("23:59:59") })
    .toInstant();
}

/** The local time of a point in time, as the value of a datetime-local input: "2026-12-24T10:00". "" for none. */
export function dateTimeInputValue(time: Temporal.Instant | null): string {
  return time ? local(time).toPlainDateTime().toString({ smallestUnit: "minute" }) : "";
}

/** The reverse of dateTimeInputValue: the text is a wall-clock time in the user's time zone */
export const fromDateTimeInput = (text: string): Temporal.Instant =>
  Temporal.PlainDateTime.from(text).toZonedDateTime(zone()).toInstant();
