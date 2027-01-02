interface Props {
  checked: boolean;
  /** Names the box for screen readers */
  title: string;
  onChange: () => void;
  id?: string;
}

/**
 * A round checkbox. It is still a real <input type="checkbox"> underneath, so keyboard
 * and screen readers work as before. The input is invisible and never changes size, so every
 * click on it counts. The circle and the checkmark that you see are drawn by the span next to it.
 */
export default function Checkbox({ checked, title, onChange, id }: Props) {
  return (
      <span className="relative inline-flex size-7 shrink-0">
      <input
          type="checkbox"
          checked={checked}
          onChange={onChange}
          aria-label={title}
          className="peer absolute inset-0 z-10 size-full cursor-pointer appearance-none rounded-full opacity-0"
          id={id}
      />
        {/* What you see. The peer-* classes react to the input's state. */}
        <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-gray-300 transition duration-200 peer-hover:border-indigo-400 peer-checked:border-indigo-600 peer-checked:bg-indigo-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-600 peer-active:scale-90 motion-reduce:transition-none dark:border-gray-600 dark:peer-checked:border-indigo-500 dark:peer-checked:bg-indigo-500"
        >
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="absolute -inset-0.5 size-[calc(100%+4px)] p-1.5 text-white"
        >
          {/* pathLength=1 makes the dash math independent of the real length */}
          <path
              d="M5 12.5l4.5 4.5L19 7.5"
              pathLength={1}
              className={`[stroke-dasharray:1_2] transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none ${
                  checked ? "[stroke-dashoffset:0] delay-100" : "[stroke-dashoffset:1.2]"
              }`}
          />
        </svg>
      </span>
    </span>
  );
}