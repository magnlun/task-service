import { BellIcon as BellOutline } from "@heroicons/react/24/outline";
import { BellIcon as BellSolid } from "@heroicons/react/24/solid";

interface Props {
  on: boolean;
  onClick: () => void;
}

/** The bell: whether a notification is sent to the system when something changes in the group */
export default function NotifyButton({ on, onClick }: Props) {
  const label = on ? "Sluta skicka notiser från gruppen" : "Skicka notiser från gruppen";
  return (
    <button
      onClick={onClick}
      title={label}
      aria-pressed={on}
      className="mr-1 rounded-md p-1 hover:bg-gray-100 dark:hover:bg-white/10"
    >
      {on ? (
        <BellSolid aria-hidden="true" className="size-5 text-indigo-600 dark:text-white" />
      ) : (
        <BellOutline aria-hidden="true" className="size-5 text-gray-400" />
      )}
      <span className="sr-only">{label}</span>
    </button>
  );
}
