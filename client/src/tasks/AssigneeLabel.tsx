import { UserIcon } from "@heroicons/react/24/outline";
import RowBadge from "../ui/RowBadge";

/** Who is responsible. Renders nothing for an unassigned task. */
export default function AssigneeLabel({ name }: { name: string | null }) {
  if (!name) return null;
  return (
    <RowBadge icon={UserIcon} title="Ansvarig" srLabel="Ansvarig: ">
      {name}
    </RowBadge>
  );
}
