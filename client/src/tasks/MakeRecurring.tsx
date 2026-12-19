import { useId, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { dateInputValue, endOfDay } from "../dates";
import type { RepeatInterval } from "../types";
import Button from "../ui/Button";
import DatePicker from "../ui/DatePicker";
import Select from "../ui/Select";
import TextInput from "../ui/TextInput";

interface Props {
    /** The due date, or null. A task needs one to recur: it is the first date. */
    dueDate: Temporal.Instant | null;
    /** endsAt: where the series ends, or null. Resolves to true if it was saved. */
    onSubmit: (every: RepeatInterval, endsAt: Temporal.Instant | null) => Promise<boolean>;
}

const CUSTOM = "custom";
const PRESETS: { value: string; label: string; every: RepeatInterval }[] = [
    { value: "7d", label: "7 dagar", every: { interval: 7, unit: "days" } },
    { value: "1m", label: "1 månad", every: { interval: 1, unit: "months" } },
    { value: "3m", label: "3 månader", every: { interval: 3, unit: "months" } },
];
const OPTIONS = [...PRESETS.map(({ value, label }) => ({ value, label })), { value: CUSTOM, label: "Annat antal dagar" }];
const MAX_DAYS = 365;

/** The "Gör återkommande" button, and the choice of interval and end date it opens. */
export default function MakeRecurring({ dueDate, onSubmit }: Props) {
    const hasDate = dueDate !== null;
    const [open, setOpen] = useState(false);
    const [choice, setChoice] = useState(PRESETS[0].value);
    const [days, setDays] = useState("");
    const [endDate, setEndDate] = useState(""); // "" = never
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const reasonId = useId();

    const customDays = Number(days);
    const customOk = Number.isInteger(customDays) && customDays >= 1 && customDays <= MAX_DAYS;
    const every: RepeatInterval | null =
        choice === CUSTOM ? (customOk ? { interval: customDays, unit: "days" } : null) : (PRESETS.find((p) => p.value === choice)?.every ?? null);

    async function submit(event: SubmitEvent) {
        event.preventDefault();
        if (!every) return;
        setBusy(true);
        setFailed(false);
        const saved = await onSubmit(every, endDate ? endOfDay(endDate) : null);
        setBusy(false);
        setFailed(!saved); // if it worked the task has changed, and this is gone
    }

    if (!open) {
        const reason = "Välj ett förfallodatum först. Det blir det första tillfället.";
        return (
            // The tooltip is on the wrapper: a disabled button shows no tooltip in every browser
            <span title={hasDate ? undefined : reason} className="inline-block">
        <Button
            type="button"
            disabled={!hasDate}
            aria-describedby={hasDate ? undefined : reasonId}
            onClick={() => setOpen(true)}
            className={hasDate ? "" : "pointer-events-none"}
        >
          Gör återkommande
        </Button>
                {!hasDate && (
                    <span id={reasonId} className="sr-only">
            {reason}
          </span>
                )}
      </span>
        );
    }

    return (
        <form onSubmit={(event) => void submit(event.nativeEvent as SubmitEvent)} className="space-y-3">
            <Select label="Hur ofta" value={choice} options={OPTIONS} onChange={setChoice} />
            {choice === CUSTOM && (
                <label className="flex items-center gap-x-2">
                    Var
                    <TextInput
                        type="number"
                        min={1}
                        max={MAX_DAYS}
                        step={1}
                        inputMode="numeric"
                        value={days}
                        onChange={(e) => setDays(e.target.value)}
                        aria-label="Antal dagar"
                        autoFocus
                        className="w-24"
                    />
                    dag
                </label>
            )}
            <label className="block space-y-1">
                <span className="text-gray-500 dark:text-gray-400">Slutdatum (valfritt)</span>
                <DatePicker
                    label="Slutdatum"
                    value={endDate}
                    onChange={setEndDate}
                    min={dateInputValue(dueDate)}
                    clearLabel="Ta bort slutdatum"
                />
            </label>
            {failed && <p className="text-red-600 dark:text-red-400">Det gick inte att göra uppgiften återkommande.</p>}
            <div className="flex gap-x-2">
                <Button type="submit" variant="primary" disabled={busy || every === null}>
                    Gör återkommande
                </Button>
                <Button type="button" onClick={() => setOpen(false)} disabled={busy}>
                    Avbryt
                </Button>
            </div>
        </form>
    );
}