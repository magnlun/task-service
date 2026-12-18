import type { UserIcon } from "@heroicons/react/24/outline";
import type { ReactNode } from "react";

interface Props {
  /** A heroicon */
  icon: typeof UserIcon;
  /** Shown on hover */
  title: string;
  /** Read before the text by screen readers, e.g. "Ansvarig: " */
  srLabel?: string;
  children: ReactNode;
}

/** A small grey icon and text in a task row, such as who is responsible */
export default function RowBadge({ icon: Icon, title, srLabel, children }: Props) {
  return (
    <span title={title} className="flex items-center gap-x-1 text-xs text-gray-500 dark:text-gray-400">
      <Icon aria-hidden="true" className="size-4" />
      {srLabel && <span className="sr-only">{srLabel}</span>}
      {children}
    </span>
  );
}
