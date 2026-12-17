import { ArrowPathIcon } from "@heroicons/react/24/outline";

export default function RepeatBadge() {
  return (
    <span title="Återkommande" className="flex items-center gap-x-1 text-xs text-gray-500 dark:text-gray-400">
      <ArrowPathIcon aria-hidden="true" className="size-4" />
      Återkommande
    </span>
  );
}
