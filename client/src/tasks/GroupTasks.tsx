import { formatMonth, monthRange } from "../dates";
import type { useGroupTasks } from "../hooks/useGroupTasks";
import Message from "../ui/Message";
import MonthNavigator from "./MonthNavigator";
import Muted from "../ui/Muted";
import TaskSection from "./TaskSection";

interface Props {
  list: ReturnType<typeof useGroupTasks>;
  offset: number;
  onOffsetChange: (offset: number) => void;
  selectedId: string | null;
  onOpen: (taskId: string) => void;
}

/** A month of the group's tasks, with the ones without a date underneath */
export default function GroupTasks({ list, offset, onOffsetChange, selectedId, onOpen }: Props) {
  const { tasks, error, toggleDone } = list;
  const month = formatMonth(monthRange(offset).first);
  const dated = tasks?.filter((t) => t.dueDate) ?? [];
  const undated = tasks?.filter((t) => !t.dueDate) ?? [];

  return (
    <section>
      <MonthNavigator label={month} offset={offset} onChange={onOffsetChange} />
      <Message text={error} className="mt-4" />
      {tasks === null && !error && <Muted className="mt-4">Laddar…</Muted>}
      {tasks !== null && dated.length === 0 && <Muted className="mt-4">Inga uppgifter i {month}.</Muted>}
      <TaskSection tasks={dated} selectedId={selectedId} onToggle={toggleDone} onOpen={(t) => onOpen(t.id)} />
      <TaskSection
        title="Utan datum"
        tasks={undated}
        selectedId={selectedId}
        onToggle={toggleDone}
        onOpen={(t) => onOpen(t.id)}
      />
    </section>
  );
}
