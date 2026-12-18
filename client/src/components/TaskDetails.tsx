import {describeRule} from "../recurrence";
import type {RepeatInterval, SubtaskData, TaskData} from "../types";
import DateTimePicker from "./DateTimePicker";
import DetailRow from "./DetailRow";
import Muted from "./Muted";
import Select from "./Select";
import Checkbox from "./Checkbox";
import MakeRecurring from "./MakeRecurring";
import DatePicker from "./DatePicker";
import {dateInputValue, endOfDay} from "../dates";
import Button from "./Button";
import Subtasks from "./Subtasks";
import type {SubtaskChanges} from "../hooks/useGroupTasks";

interface Props {
    task: TaskData;
    groupName: string;
    /** The usernames of the group, or null while they load */
    members: string[] | null;
    onToggle: () => void;
    /** null: nobody is responsible */
    onAssign: (username: string | null) => void;
    onDueChange: (due: string | null) => void;
    /** Make the task recurring, ending at endsAt (ISO 8601) or never. Resolves to true if it was saved. */
    onMakeRecurring: (every: RepeatInterval, endsAt: string | null) => Promise<boolean>;
    /** Set when the recurring task ends (ISO 8601), or null for never */
    onSeriesEnd: (endsAt: string | null) => void;
    onDelete: () => void;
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
                                        onAssign,
                                        onDueChange,
                                        onMakeRecurring,
                                        onSeriesEnd,
                                        onDelete,
                                        onAddSubtask,
                                        onChangeSubtask,
                                        onDeleteSubtask,
                                    }: Props) {
    // Normally the assignee is a member. Keep them in the list anyway, so the select never shows the wrong person.
    const names = new Set(members ?? []);
    if (task.assignee) names.add(task.assignee);
    const options = [NOBODY, ...[...names].sort().map((name) => ({ value: name, label: name }))];

    return (
        <dl className="space-y-5 text-sm/6">
            <DetailRow label="Status">
        <span className="flex items-center gap-x-2">
          <Checkbox checked={ task.status === "done" } title={ task.title } onChange={ onToggle }/>
            { task.status === "done" ? "Klar" : "Inte klar" }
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
            <DetailRow label="Ansvarig">
                <Select
                    label="Ansvarig"
                    value={ task.assignee ?? "" }
                    options={ options }
                    disabled={ members === null }
                    onChange={ (value) => onAssign(value || null) }
                />
            </DetailRow>
            <DetailRow label="Förfaller">
                <DateTimePicker label="Förfaller" value={ task.dueDate } clearable={ !task.seriesId }
                                onChange={ onDueChange }/>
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
            <div className="border-t border-gray-200 pt-5 dark:border-white/10">
                <Button type="button" variant="danger" onClick={ onDelete }>
                    Ta bort uppgift
                </Button>
            </div>
        </dl>
    );
}
