import type { TaskData } from "../types";
import TaskRow from "./TaskRow";

interface Props {
  title?: string;
  tasks: TaskData[];
  selectedId: string | null;
  onToggle: (task: TaskData) => void;
  onOpen: (task: TaskData) => void;
}

export default function TaskSection({ title, tasks, selectedId, onToggle, onOpen }: Props) {
  if (tasks.length === 0) return null;
  return (
    <div className={title ? "mt-8" : "mt-4"}>
      {title && <h2 className="px-3 text-sm/6 font-semibold text-gray-500 dark:text-gray-400">{title}</h2>}
      <ul role="list" className="divide-y divide-gray-100 dark:divide-white/10">
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            selected={task.id === selectedId}
            onToggle={() => onToggle(task)}
            onOpen={() => onOpen(task)}
          />
        ))}
      </ul>
    </div>
  );
}
