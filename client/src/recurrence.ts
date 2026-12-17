const FREQUENCIES: Record<string, [every: string, unit: string]> = {
  DAILY: ["varje dag", "dag"],
  WEEKLY: ["varje vecka", "vecka"],
  MONTHLY: ["varje månad", "månad"],
  YEARLY: ["varje år", "år"],
};

function ordinalEnding(n: number): string {
  return [1, 2].includes(n % 10) && ![11, 12].includes(n % 100) ? ":a" : ":e";
}

const DAYS: Record<string, string> = {
  MO: "måndag",
  TU: "tisdag",
  WE: "onsdag",
  TH: "torsdag",
  FR: "fredag",
  SA: "lördag",
  SU: "söndag",
};

/** An iCalendar rule such as "FREQ=WEEKLY;BYDAY=MO,WE" in words. Unknown parts are left out. */
export function describeRule(rrule: string): string {
  const parts = Object.fromEntries(
    rrule
      .replace(/^RRULE:/, "")
      .split(";")
      .map((p) => p.split("=") as [string, string]),
  );
  const freq = FREQUENCIES[parts.FREQ ?? ""];
  if (!freq) return rrule;
  const interval = Number(parts.INTERVAL ?? 1);
  let text = interval > 1 ? `Var ${interval}${ordinalEnding(interval)} ${freq[1]}` : freq[0];
  if (parts.BYDAY) {
    const days = parts.BYDAY.split(",").map((d) => DAYS[d.replace(/^[+-]?\d+/, "")] ?? d);
    text += ` (${days.join(", ")})`;
  }
  if (parts.COUNT) text += `, ${parts.COUNT} gånger`;
  return text;
}
