import { classNames } from "../classNames";

export type View = "month" | "flow";

const VIEWS: { value: View; label: string }[] = [
  { value: "month", label: "Månad" },
  { value: "flow", label: "Flöde" },
];

interface Props {
  view: View;
  onChange: (view: View) => void;
}

/** Two buttons that switch between the month view and the flow view */
export default function ViewSwitch({ view, onChange }: Props) {
  return (
    <div role="group" aria-label="Visa uppgifter som" className="inline-flex rounded-md shadow-xs">
      {VIEWS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
          className={classNames(
            "px-3 py-1.5 text-sm/6 font-semibold outline-1 -outline-offset-1 first:rounded-l-md last:rounded-r-md",
            view === value
              ? "bg-indigo-600 text-white outline-indigo-600"
              : "bg-white text-gray-900 outline-gray-300 hover:bg-gray-50 dark:bg-white/5 dark:text-white dark:outline-white/10 dark:hover:bg-white/10",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
