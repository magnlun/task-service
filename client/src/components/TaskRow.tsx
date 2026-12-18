import {classNames} from "../classNames";
import {formatDue, isOverdue} from "../dates";
import {ListBulletIcon} from "@heroicons/react/24/outline";
import type {TaskData} from "../types";
import AssigneeLabel from "./AssigneeLabel";
import RepeatBadge from "./RepeatBadge";
import Checkbox from "./Checkbox";

interface Props {
    task: TaskData;
    selected: boolean;
    onToggle: () => void;
    onOpen: () => void;
}

export default function TaskRow({ task, selected, onToggle, onOpen }: Props) {
    const done = task.status === "done";
    return (
        <li
            className={ classNames(
                "flex items-center px-3 text-sm/6 transition-colors",
                selected
                    ? "bg-indigo-50 hover:bg-indigo-100/70 dark:bg-white/10 dark:hover:bg-white/15"
                    : "hover:bg-gray-50 dark:hover:bg-white/5",
            ) }
        >
            <Checkbox checked={ done } title={ "Klar: " + task.title } onChange={ onToggle }/>
            <button
                type="button"
                onClick={ onOpen }
                aria-expanded={ selected }
                className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-y-0.5 self-stretch py-3 pl-3 text-left sm:flex-row sm:items-center sm:gap-x-3 sm:gap-y-0"
            >
        <span
            className={ classNames(
                "shrink-0 sm:w-36",
                task.dueDate ? "" : "hidden sm:block",
                isOverdue(task.dueDate) && !done
                    ? "font-medium text-red-600 dark:text-red-400"
                    : "text-gray-500 dark:text-gray-400",
            ) }
        >
          { task.dueDate ? formatDue(task.dueDate) : "" }
        </span>
                <span
                    className={ classNames(
                        "max-w-full min-w-0 truncate font-semibold sm:flex-1",
                        done ? "text-gray-400 line-through dark:text-gray-500" : "",
                    ) }
                >
          { task.title }
        </span>
                { task.subtasks.length > 0 && (
                    <span title="Deluppgifter klara" className="flex items-center gap-x-1 text-xs text-gray-500 dark:text-gray-400">
                        <ListBulletIcon aria-hidden="true" className="size-4"/>
                        <span className="sr-only">Deluppgifter klara: </span>
                        { task.subtasks.filter((s) => s.done).length }/{ task.subtasks.length }
                    </span>
                ) }
                <AssigneeLabel name={ task.assignee }/>
                { task.seriesId && <RepeatBadge/> }
            </button>
        </li>
    );
}
