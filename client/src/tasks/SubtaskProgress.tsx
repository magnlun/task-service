import { ListBulletIcon } from "@heroicons/react/24/outline";
import type { SubtaskData } from "../types";
import RowBadge from "../ui/RowBadge";

/** How many of a task's subtasks are done, e.g. 2/5. Renders nothing for a task without subtasks. */
export default function SubtaskProgress({ subtasks }: { subtasks: SubtaskData[] }) {
  if (subtasks.length === 0) return null;
  return (
    <RowBadge icon={ListBulletIcon} title="Deluppgifter klara" srLabel="Deluppgifter klara: ">
      {subtasks.filter((s) => s.done).length}/{subtasks.length}
    </RowBadge>
  );
}
