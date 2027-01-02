import {describeRule} from "../recurrence";
import type {Temporal} from "temporal-polyfill";
import type {RepeatInterval, SubtaskData, TaskData} from "../types";
import DetailRow from "../ui/DetailRow";
import Muted from "../ui/Muted";
import Checkbox from "../ui/Checkbox";
import MakeRecurring from "./MakeRecurring";
import DatePicker from "../ui/DatePicker";
import {dateInputValue, endOfDay} from "../dates";
import Subtasks from "./Subtasks";
import type {SubtaskChanges} from "../hooks/useGroupTasks";
import { useId } from 'react';


interface Props {
    task: TaskData;
    groupName: string;
    /** The usernames of the group, or null while they load */
    members: string[] | null;
    onToggle: () => void;
    /** Make the task recurring, ending at endsAt or never. Resolves to true if it was saved. */
    onMakeRecurring: (every: RepeatInterval, endsAt: Temporal.Instant | null) => Promise<boolean>;
    /** Set when the recurring task ends, or null for never */
    onSeriesEnd: (endsAt: Temporal.Instant | null) => void;
    /** Resolves to true if it was saved */
    onAddSubtask: (title: string) => Promise<boolean>;
    onChangeSubtask: (subtask: SubtaskData, changes: SubtaskChanges) => void;
    onDeleteSubtask: (subtask: SubtaskData) => void;
}

const NOBODY = { value: "", label: "Ingen ansvarig" };

/** What the details panel shows for one task. Responsible and due date can be changed here. */
export default function TaskDetails({
                                        task,
                                        groupName,
                                        members,
                                        onToggle,
                                        onMakeRecurring,
                                        onSeriesEnd,
                                        onAddSubtask,
                                        onChangeSubtask,
                                        onDeleteSubtask,
                                    }: Props) {

    const statusCheckboxId = useId();
    return (
        <dl className="space-y-5 text-sm/6">
            <DetailRow label="Status">
        <span className="flex items-center gap-x-2">
          <Checkbox checked={ task.status === "done" } title={ task.title } onChange={ onToggle }
                    id={ statusCheckboxId }/>
            <label htmlFor={ statusCheckboxId } className={"select-none"}>
            { task.status === "done" ? "Klar" : "Inte klar" }
            </label>
        </span>
            </DetailRow>
            <DetailRow label="Deluppgifter">
                <Subtasks
                    key={ task.id }
                    subtasks={ task.subtasks }
                    members={ members }
                    onAdd={ onAddSubtask }
                    onToggle={ (subtask) => onChangeSubtask(subtask, { done: !subtask.done }) }
                    onRename={ (subtask, title) => onChangeSubtask(subtask, { title }) }
                    onAssign={ (subtask, assignee) => onChangeSubtask(subtask, { assignee }) }
                    onDelete={ onDeleteSubtask }
                />
            </DetailRow>
            { task.rrule && (
                <DetailRow label="Återkommer">
                    { describeRule(task.rrule) }
                    <Muted className="mt-1">När du ändrar ansvarig eller datum får du välja om det gäller bara den här
                        uppgiften eller fler.</Muted>
                </DetailRow>
            ) }
            { task.seriesId && (
                <DetailRow label="Slutdatum">
                    <DatePicker
                        label="Slutdatum"
                        value={ dateInputValue(task.seriesEndsAt) }
                        onChange={ (date) => onSeriesEnd(date ? endOfDay(date) : null) }
                        clearLabel="Ta bort slutdatum"
                    />
                    <Muted
                        className="mt-1">{ task.seriesEndsAt ? "Efter slutdatumet kommer inga fler tillfällen." : "Utan slutdatum fortsätter det för alltid." }</Muted>
                </DetailRow>
            ) }
            { !task.seriesId && (
                <DetailRow label="Återkommer">
                    <MakeRecurring key={ task.id } dueDate={ task.dueDate } onSubmit={ onMakeRecurring }/>
                </DetailRow>
            ) }
            <DetailRow label="Grupp">{ groupName }</DetailRow>
        </dl>
    );
}
