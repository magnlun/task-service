import { useEffect, useRef, useState } from "react";

interface Props {
  /** Names the field for screen readers */
  label: string;
  /** An ISO 8601 time, or null for no date */
  value: string | null;
  /** Called with an ISO 8601 time, or null when the date is removed (see `clearable`) */
  onChange: (value: string | null) => void;
  /** Show a button that removes the date */
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The value of a datetime-local input: the local time, "2026-12-24T10:00" */
function toInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** How long to wait after the last keystroke before the change is reported */
const SETTLE_MS = 700;

/**
 * A date and time picker, using the browser's own. Typing a date fires a change for every digit,
 * so the change is reported when the user pauses, leaves the field or presses Enter.
 */
export default function DateTimePicker({ label, value, onChange, clearable = false, disabled, className = "" }: Props) {
  const [draft, setDraft] = useState(toInputValue(value));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Follow the value when it changes from outside: another task was opened, or it was saved
  useEffect(() => setDraft(toInputValue(value)), [value]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function commit(text: string) {
    clearTimeout(timer.current);
    if (!text || text === toInputValue(value)) return; // empty means the field is half typed
    onChange(new Date(text).toISOString()); // the text is in the user's time zone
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
        className="block min-w-0 rounded-md bg-white px-3 py-1.5 text-sm/6 text-gray-900 outline-1 -outline-offset-1 outline-gray-300 focus:outline-2 focus:-outline-offset-2 focus:outline-indigo-600 disabled:opacity-50 dark:bg-white/5 dark:text-white dark:outline-white/10 dark:scheme-dark dark:focus:outline-indigo-500"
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
