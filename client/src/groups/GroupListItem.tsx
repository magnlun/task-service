import { Link } from "@tanstack/react-router";
import { classNames } from "../classNames";
import type { Group } from "../types";
import GroupBadge from "./GroupBadge";
import NotifyButton from "./NotifyButton";

interface Props {
  group: Group;
  selected: boolean;
  notifying: boolean;
  onToggleNotify: () => void;
}

export default function GroupListItem({ group, selected, notifying, onToggleNotify }: Props) {
  return (
    <li>
      <div
        className={classNames(
          selected
            ? "bg-gray-50 text-indigo-600 dark:bg-white/5 dark:text-white"
            : "text-gray-700 hover:bg-gray-50 hover:text-indigo-600 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white",
          "group flex items-center gap-x-1 rounded-md text-sm/6 font-semibold",
        )}
      >
        {/* A real link: it has an address, so it can be bookmarked and opened in a new tab */}
        <Link
          to="/groups/$groupId"
          params={{ groupId: group.id }}
          className="flex min-w-0 flex-1 items-center gap-x-3 p-2 text-left"
        >
          <GroupBadge name={group.name} selected={selected} />
          <span className="truncate">{group.name}</span>
        </Link>
        <NotifyButton on={notifying} onClick={onToggleNotify} />
      </div>
    </li>
  );
}
