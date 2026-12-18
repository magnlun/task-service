import type { Group } from "../types";
import GroupList from "../groups/GroupList";
import SidebarHeader from "./SidebarHeader";
import UserMenu from "./UserMenu";

interface Props {
  username: string;
  groups: Group[];
  groupsLoaded: boolean;
  groupsError: string;
  onCreateGroup: (name: string) => Promise<Group | undefined>;
  notifying: string[];
  selectedId: string | null;
  onToggleNotify: (groupId: string) => void;
  onDisconnect: () => void;
}

export default function Sidebar({
  username,
  groups,
  groupsLoaded,
  groupsError,
  onCreateGroup,
  notifying,
  selectedId,
  onToggleNotify,
  onDisconnect,
}: Props) {
  return (
    <div className="relative flex grow flex-col gap-y-5 overflow-y-auto border-r border-gray-200 bg-white px-6 dark:border-white/10 dark:bg-gray-900 dark:before:pointer-events-none dark:before:absolute dark:before:inset-0 dark:before:bg-black/10">
      <SidebarHeader />
      <nav className="relative flex flex-1 flex-col">
        <ul role="list" className="flex flex-1 flex-col gap-y-7">
          <li>
            <GroupList
              groups={groups}
              loaded={groupsLoaded}
              error={groupsError}
              notifying={notifying}
              selectedId={selectedId}
              onToggleNotify={onToggleNotify}
              onCreate={onCreateGroup}
            />
          </li>
          <li className="-mx-6 mt-auto">
            <UserMenu username={username} onDisconnect={onDisconnect} />
          </li>
        </ul>
      </nav>
    </div>
  );
}
