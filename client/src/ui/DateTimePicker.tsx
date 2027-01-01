import { useEffect, useRef, useState } from "react";
import type { Temporal } from "temporal-polyfill";
import { dateTimeInputValue as toInputValue, fromDateTimeInput } from "../dates";

interface Props {
  /** Names the field for screen readers */
  label: string;
  /** The point in time shown, or null for no date */
  value: Temporal.Instant | null;
  /** Called with the new point in time, or null when the date is removed (see `clearable`) */
  onChange: (value: Temporal.Instant | null) => void;
  /** Show a button that removes the date */
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
}

/** How long to wait after the last keystroke before the change is reported */
const SETTLE_MS = 700;

/**
 * A date and time picker, using the browser's own. Typing a date fires a change for every digit,
 * so the change is reported when the user pauses, leaves the field or presses Enter.
 */
export default function DateTimePicker({ label, value, onChange, clearable = false, disabled, className = "" }: Props) {
  const shown = toInputValue(value);
  const [draft, setDraft] = useState(shown);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Follow the value when it changes from outside: another task was opened, or it was saved. Keyed on the text,
  // since every reload makes a new Instant: a refresh with the same time must not throw away what is being typed.
  useEffect(() => setDraft(shown), [shown]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function commit(text: string) {
    clearTimeout(timer.current);
    if (!text || text === shown) return; // empty means the field is half typed
    onChange(fromDateTimeInput(text));
  }

  return (
    <div className={`flex items-center gap-x-3 ${className}`}>
      <input
        type="datetime-local"
        aria-label={label}
        value={draft}
        disabled={disabled}
        onChange={(e) => {
          setDraft(e.target.value);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => commit(e.target.value), SETTLE_MS);
        }}
        onBlur={() => commit(draft)}
        onKeyDown={(e) => e.key === "Enter" && commit(draft)}
        className="block min-w-0 rounded-md bg-white px-3 py-1.5 text-sm/6 pointer-coarse:text-base/6 text-gray-900 outline-1 -outline-offset-1 outline-gray-300 focus:outline-2 focus:-outline-offset-2 focus:outline-indigo-600 disabled:opacity-50 dark:bg-white/5 dark:text-white dark:outline-white/10 dark:scheme-dark dark:focus:outline-indigo-500"
      />
      {clearable && value && (
        <button
          type="button"
          onClick={() => onChange(null)}
          disabled={disabled}
          className="text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
        >
          Ta bort datum
        </button>
      )}
    </div>
  );
}
