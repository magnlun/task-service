import { UserIcon } from "@heroicons/react/24/outline";

/** Who is responsible. Renders nothing for an unassigned task. */
export default function AssigneeLabel({ name }: { name: string | null }) {
  if (!name) return null;
  return (
    <span title="Ansvarig" className="flex items-center gap-x-1 text-xs text-gray-500 dark:text-gray-400">
      <UserIcon aria-hidden="true" className="size-4" />
      <span className="sr-only">Ansvarig: </span>
      {name}
    </span>
  );
}
