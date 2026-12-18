import type { Group } from "../types";
import GroupListItem from "./GroupListItem";
import Message from "../ui/Message";
import Muted from "../ui/Muted";
import NewGroupForm from "./NewGroupForm";

interface Props {
  groups: Group[];
  loaded: boolean;
  error: string;
  notifying: string[];
  selectedId: string | null;
  onToggleNotify: (groupId: string) => void;
  onCreate: (name: string) => Promise<Group | undefined>;
}

export default function GroupList({
  groups,
  loaded,
  error,
  notifying,
  selectedId,
  onToggleNotify,
  onCreate,
}: Props) {
  return (
    <div>
      <div className="text-xs/6 font-semibold text-gray-400">Grupper</div>
      <ul role="list" className="-mx-2 mt-2 space-y-1">
        {groups.map((group) => (
          <GroupListItem
            key={group.id}
            group={group}
            selected={group.id === selectedId}
            notifying={notifying.includes(group.id)}
            onToggleNotify={() => onToggleNotify(group.id)}
          />
        ))}
      </ul>
      {loaded && groups.length === 0 && <Muted className="mt-2">Inga grupper ännu</Muted>}
      <NewGroupForm onCreate={onCreate} />
      <Message text={error} className="mt-2" />
    </div>
  );
}
