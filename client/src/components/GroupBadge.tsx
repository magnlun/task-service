import { classNames } from "../classNames";

/** The group's initial in a small square. Must sit inside an element with the "group" class. */
export default function GroupBadge({ name, selected }: { name: string; selected: boolean }) {
  return (
    <span
      className={classNames(
        selected
          ? "border-indigo-600 text-indigo-600 dark:border-white/10 dark:text-white"
          : "border-gray-200 text-gray-400 group-hover:border-indigo-600 group-hover:text-indigo-600 dark:border-white/15 dark:group-hover:border-white/20 dark:group-hover:text-white",
        "flex size-6 shrink-0 items-center justify-center rounded-lg border bg-white text-[0.625rem] font-medium dark:bg-white/5",
      )}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
