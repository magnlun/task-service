import {useNavigate, useParams, useSearch} from "@tanstack/react-router";
import {useState} from "react";
import {monthParam, offsetFromMonthParam, offsetOfDate} from "../dates";
import {TaskChanges, useGroupTasks} from "../hooks/useGroupTasks";
import type {Group, RepeatInterval, Scope, Settings, TaskData} from "../types";
import {useMembers} from "../hooks/useMembers";
import GroupHeader from "./GroupHeader";
import DetailPanel from "./DetailPanel";
import FlowTasks from "./FlowTasks";
import GroupTasks from "./GroupTasks";
import InviteForm from "./InviteForm";
import LeaveOrDeleteButton from "./LeaveOrDeleteButton";
import MemberList from "./MemberList";
import Message from "./Message";
import NewTask from "./NewTask";
import TaskDetails from "./TaskDetails";
import ViewSwitch, {type View} from "./ViewSwitch";
import {DEFAULTS} from "../hooks/useSettings";
import {DeleteScopeDialog, EditScopeDialog} from "./SeriesDialogs";

interface Props {
    token: string;
    group: Group;
    /** Change this to reload members and tasks, e.g. when a group event arrives */
    refreshKey: number;
    /** The user left or deleted the group */
    onGone: (group: Group) => void;
    onChooseView: (view: View) => void;
    onShowDone: (show: boolean) => void;
    settings: Settings | null;
}

/** Everything about one group in the main panel */
export default function GroupView({ token, group, settings, onChooseView, refreshKey, onGone, onShowDone }: Props) {
    const { members, error: membersError, reload } = useMembers(token, group.id, refreshKey);
    const [actionError, setActionError] = useState("");
    const [createdCount, setCreatedCount] = useState(0);
    const navigate = useNavigate();
    // The address says which month and which task: /groups/:groupId/tasks/:taskId?month=2026-12
    const search = useSearch({ from: "/groups/$groupId" });
    const offset = offsetFromMonthParam(search.month);
    const view: View = settings?.defaultView === "flow" ? "flow" : "month";
    const taskId = useParams({ strict: false }).taskId ?? null;
    const list = useGroupTasks(token, group.id, refreshKey + createdCount, view === "flow" ? { flow: true } : {
        flow: false,
        offset
    });
    const selected = list.tasks?.find((t) => t.id === taskId) ?? null;

    const params = { groupId: group.id };
    const closeTask = () => void navigate({ to: "/groups/$groupId", params, search: (prev) => prev });
    // A second click on the open task closes it
    const toggleTask = (id: string) =>
        id === taskId
            ? closeTask()
            : void navigate({
                to: "/groups/$groupId/tasks/$taskId",
                params: { ...params, taskId: id },
                search: (prev) => prev
            });

    // A change of assignee or date in a series waits here until the user has said how far it reaches
    const [pendingEdit, setPendingEdit] = useState<{ task: TaskData; changes: TaskChanges } | null>(null);
    const [pendingDelete, setPendingDelete] = useState<TaskData | null>(null);

    /** Assignee or date: in a series the user is asked first */
    function edit(task: TaskData, changes: TaskChanges) {
        if (task.seriesId) setPendingEdit({ task, changes });
        else if (changes.dueDate !== undefined) void changeDue(task, changes.dueDate);
        else void list.update(task, changes);
    }

    async function confirmEdit(scope: Scope) {
        if (!pendingEdit) return;
        const { task, changes } = pendingEdit;
        setPendingEdit(null);
        if (scope === "this") {
            if (changes.dueDate !== undefined) await changeDue(task, changes.dueDate);
            else await list.update(task, changes);
            return;
        }
        const saved = await list.updateSeries(task, changes, scope);
        if (saved) {
            // The id changes when the date moved, or the task went to a new series
            void navigate({
                to: "/groups/$groupId/tasks/$taskId",
                params: { ...params, taskId: saved.id },
                search: (prev) => (saved.dueDate && view === "month" ? {
                    ...prev,
                    month: monthParam(offsetOfDate(saved.dueDate))
                } : prev),
                replace: true,
            });
        }
    }

    async function deleteTask(task: TaskData, scope?: Scope) {
        setPendingDelete(null);
        if (await list.remove(task, scope)) closeTask();
    }

    /** Set the date, and show the month it is in if that is another one */
    async function changeDue(task: TaskData, due: string | null) {
        const saved = await list.update(task, { dueDate: due });
        if (saved && due && view === "month") {
            void navigate({
                to: "/groups/$groupId/tasks/$taskId",
                params: { ...params, taskId: task.id },
                search: { month: monthParam(offsetOfDate(due)) },
            });
        }
    }

    async function makeRecurring(task: TaskData, every: RepeatInterval, endsAt: string | null): Promise<boolean> {
        const first = await list.makeRecurring(task, every, endsAt);
        if (first) {
            void navigate({
                to: "/groups/$groupId/tasks/$taskId",
                params: { ...params, taskId: first.id },
                search: (prev) => prev,
                replace: true,
            });
        }
        return first !== null;
    }

    const changeView = (next: View) => {
        if (next !== settings?.defaultView) onChooseView(next); // the choice becomes the setting, so the address needs no mark
        void navigate({ to: "/groups/$groupId", params, search: {} });
    };
    const changeMonth = (next: number) =>
        void navigate({ to: "/groups/$groupId", params, search: { month: monthParam(next) } }); // the open task is in the old month

    return (
        <section className="space-y-6">
            <div className="space-y-2">
                <GroupHeader name={ group.name }>
                    { members !== null && (
                        <LeaveOrDeleteButton
                            token={ token }
                            group={ group }
                            alone={ members.length === 1 }
                            onGone={ onGone }
                            onError={ setActionError }
                        />
                    ) }
                </GroupHeader>
                <MemberList members={ members }/>
                <InviteForm token={ token } groupId={ group.id } onInvited={ reload }/>
                <Message text={ actionError || membersError }/>
            </div>
            <NewTask token={ token } groupId={ group.id } onCreated={ () => setCreatedCount((n) => n + 1) }/>
            <ViewSwitch view={ view } onChange={ changeView }/>
            { view === "flow" ? (
                <FlowTasks list={ list } selectedId={ selected?.id ?? null } onOpen={ toggleTask }
                           showDone={ settings?.showDone ?? DEFAULTS.showDone } onShowDone={ onShowDone }/>
            ) : (
                <GroupTasks
                    list={ list }
                    offset={ offset }
                    onOffsetChange={ changeMonth }
                    selectedId={ selected?.id ?? null }
                    onOpen={ toggleTask }
                />
            ) }
            <DetailPanel open={ selected !== null } title={ selected?.title ?? "" } onClose={ closeTask }>
                { selected && (
                    <TaskDetails
                        task={ selected }
                        groupName={ group.name }
                        members={ members }
                        onToggle={ () => list.toggleDone(selected) }
                        onAssign={ (username) => edit(selected, { assignee: username }) }
                        onDueChange={ (due) => edit(selected, { dueDate: due }) }
                        onMakeRecurring={ (every, endsAt) => makeRecurring(selected, every, endsAt) }
                        onDelete={ () => (selected.seriesId ? setPendingDelete(selected) : void deleteTask(selected)) }
                        onSeriesEnd={ (endsAt) => void list.setSeriesEnd(selected, endsAt) }
                        onAddSubtask={ (title) => list.addSubtask(selected, title) }
                        onChangeSubtask={ (subtask, changes) => void list.updateSubtask(selected, subtask, changes) }
                        onDeleteSubtask={ (subtask) => void list.removeSubtask(selected, subtask) }
                    />
                ) }
            </DetailPanel>
            { pendingEdit && <EditScopeDialog open onConfirm={ (scope) => void confirmEdit(scope) }
                                              onCancel={ () => setPendingEdit(null) }/> }
            { pendingDelete && (
                <DeleteScopeDialog open onConfirm={ (scope) => void deleteTask(pendingDelete, scope) }
                                   onCancel={ () => setPendingDelete(null) }/>
            ) }
        </section>
    );
}
