import { useEffect, useRef, useState } from "react";

interface Props {
    /** Names the field for screen readers */
    label: string;
    /** "2026-12-24", or "" for no date */
    value: string;
    /** Called with a date such as "2026-12-24", or "" when it is removed (see `clearLabel`) */
    onChange: (value: string) => void;
    /** The earliest date that can be picked, "2026-12-24" */
    min?: string;
    /** Text of a button that removes the date. Without it there is no such button. */
    clearLabel?: string;
    disabled?: boolean;
    className?: string;
}

/** How long to wait after the last keystroke before the change is reported */
const SETTLE_MS = 700;

/** A date picker, using the browser's own. Like DateTimePicker, it reports when the user pauses or leaves the field. */
export default function DatePicker({ label, value, onChange, min, clearLabel, disabled, className = "" }: Props) {
    const [draft, setDraft] = useState(value);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    useEffect(() => setDraft(value), [value]);
    useEffect(() => () => clearTimeout(timer.current), []);

    function commit(text: string) {
        clearTimeout(timer.current);
        if (!text || text === value) return; // empty means the field is half typed
        if (min && text < min) return setDraft(value); // before the earliest date: back to what it was
        onChange(text);
    }

    return (
        <div className={`flex items-center gap-x-3 ${className}`}>
            <input
                type="date"
                aria-label={label}
                value={draft}
                min={min}
                disabled={disabled}
                onChange={(e) => {
                    setDraft(e.target.value);
                    clearTimeout(timer.current);
                    timer.current = setTimeout(() => commit(e.target.value), SETTLE_MS);
                }}
                onBlur={() => commit(draft)}
                onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault(); // inside a form, Enter would submit it before the date has been taken in
                    commit(draft);
                }}
                className="block min-w-0 rounded-md bg-white px-3 py-1.5 text-sm/6 pointer-coarse:text-base/6 text-gray-900 outline-1 -outline-offset-1 outline-gray-300 focus:outline-2 focus:-outline-offset-2 focus:outline-indigo-600 disabled:opacity-50 dark:bg-white/5 dark:text-white dark:outline-white/10 dark:scheme-dark dark:focus:outline-indigo-500"
            />
            {clearLabel && value && (
                <button
                    type="button"
                    onClick={() => onChange("")}
                    disabled={disabled}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                >
                    {clearLabel}
                </button>
            )}
        </div>
    );
}