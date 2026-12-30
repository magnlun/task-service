import {getRouteApi, useNavigate, useParams, useRouterState} from "@tanstack/react-router";
import {useState} from "react";
import {errorText} from "../api";
import type {Temporal} from "temporal-polyfill";
import {monthParam, offsetFromMonthParam, offsetOfDate} from "../dates";
import {TaskChanges, useGroupTasks} from "../hooks/useGroupTasks";
import type {Group, RepeatInterval, Scope, Settings, TaskData} from "../types";
import {useLiveEvents} from "../hooks/useLiveEvents";
import {useLoaded} from "../hooks/useLoaded";
import {useReload} from "../hooks/useReload";
import {useSession} from "../session-context";
import GroupHeader from "./GroupHeader";
import DetailPanel from "../ui/DetailPanel";
import FlowTasks from "../tasks/FlowTasks";
import GroupTasks from "../tasks/GroupTasks";
import InviteForm from "./InviteForm";
import LeaveOrDeleteButton from "./LeaveOrDeleteButton";
import MemberList from "./MemberList";
import Message from "../ui/Message";
import NewTask from "../tasks/NewTask";
import TaskDetails from "../tasks/TaskDetails";
import ViewSwitch, {type View} from "../tasks/ViewSwitch";
import ShowDoneButton from "../tasks/ShowDoneButton";
import {DEFAULTS} from "../hooks/useSettings";
import {DeleteScopeDialog, EditScopeDialog} from "../tasks/SeriesDialogs";
import RoundButton from "../ui/CircleButton";
import {TrashIcon, UserPlusIcon} from "@heroicons/react/24/outline";
import {AddPersonButton} from "./AddPersonButton";

interface Props {
    token: string;
    group: Group;
    /** The user left or deleted the group */
    onGone: (group: Group) => void;
    onChooseView: (view: View) => void;
    onShowDone: (show: boolean) => void;
    /** Renames the group. Throws if the server says no. */
    onRename: (name: string) => Promise<void>;
    settings: Settings | null;
}

const route = getRouteApi("/app/groups/$groupId");

/** Everything about one group in the main panel */
export default function GroupView({ token, group, settings, onChooseView, onGone, onShowDone, onRename }: Props) {
    const loaded = route.useLoaderData();
    const { data: members, error: membersError } = useLoaded(loaded?.members);
    const list = useGroupTasks(token, group.id, loaded?.tasks);
    useLiveEvents(useSession().live.listen, list.apply);
    const { reloadGroup } = useReload();
    const reload = () => void reloadGroup(group.id);
    const [actionError, setActionError] = useState("");
    const navigate = useNavigate();
    // The address says which month and which task: /groups/:groupId/tasks/:taskId?month=2026-12
    // The month is read from where the user is going, so that it changes at once and its tasks follow when they are loaded
    const offset = offsetFromMonthParam(useRouterState({ select: (state) => state.location.search.month }));
    const view: View = settings?.defaultView === "flow" ? "flow" : "month";
    const taskId = useParams({ strict: false }).taskId ?? null;
    const selected = list.tasks?.find((t) => t.id === taskId) ?? null;

    const params = { groupId: group.id };
    const closeTask = () => void navigate({ to: "/groups/$groupId", params, search: (prev) => prev });
    /**
     * Show a task. month: show the month of this due date (in the month view). replace: instead of the address
     * in the history, for when the open task got a new id.
     */
    const openTask = (id: string, { month, replace = false }: {
        month?: Temporal.Instant | null;
        replace?: boolean
    } = {}) =>
        void navigate({
            to: "/groups/$groupId/tasks/$taskId",
            params: { ...params, taskId: id },
            search: (prev) => (month && view === "month" ? { ...prev, month: monthParam(offsetOfDate(month)) } : prev),
            replace,
        });
    // A second click on the open task closes it
    const toggleTask = (id: string) => (id === taskId ? closeTask() : openTask(id));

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
        // The id changes when the date moved, or the task went to a new series
        if (saved) openTask(saved.id, { month: saved.dueDate, replace: true });
    }

    async function deleteTask(task: TaskData, scope?: Scope) {
        setPendingDelete(null);
        if (await list.remove(task, scope)) closeTask();
    }

    /** Set the date, and show the month it is in if that is another one */
    async function changeDue(task: TaskData, due: Temporal.Instant | null) {
        const saved = await list.update(task, { dueDate: due });
        if (saved && due && view === "month") openTask(task.id, { month: due });
    }

    async function makeRecurring(task: TaskData, every: RepeatInterval, endsAt: Temporal.Instant | null): Promise<boolean> {
        const first = await list.makeRecurring(task, every, endsAt);
        if (first) openTask(first.id, { replace: true });
        return first !== null;
    }

    async function rename(name: string): Promise<boolean> {
        try {
            await onRename(name);
            setActionError("");
            return true;
        } catch (err) {
            setActionError(errorText(err));
            return false;
        }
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
                <GroupHeader name={ group.name } onRename={ rename }>
                    <AddPersonButton addPerson={reload} groupId={group.id} token={ token } />
                    { members !== null && (
                        <LeaveOrDeleteButton
                            token={ token }
                            group={ group }
                            alone={ members.length === 1 }
                            onGone={ onGone }
                            onError={ setActionError }
                        />
                    ) }
                    { view === "flow" && (
                        <ShowDoneButton showDone={ settings?.showDone ?? DEFAULTS.showDone } onChange={ onShowDone }/>
                    ) }
                    <ViewSwitch view={ view } onChange={ changeView }/>
                </GroupHeader>
                <MemberList members={ members }/>
                <Message text={ actionError || membersError }/>
            </div>
            <NewTask token={ token } groupId={ group.id } onCreated={ reload }/>
            { view === "flow" ? (
                <FlowTasks list={ list } selectedId={ selected?.id ?? null } onOpen={ toggleTask }
                           showDone={ settings?.showDone ?? DEFAULTS.showDone }/>
            ) : (
                <GroupTasks
                    list={ list }
                    offset={ offset }
                    onOffsetChange={ changeMonth }
                    selectedId={ selected?.id ?? null }
                    onOpen={ toggleTask }
                />
            ) }
            <DetailPanel open={ selected !== null } onClose={ closeTask }
                         onAssign={ (username) => edit(selected!, { assignee: username }) } members={ members ?? [] }
                         task={ selected } onDueDateChange={ (due) => edit(selected!, { dueDate: due }) }
                         onDelete={ () => (selected!.seriesId ? setPendingDelete(selected) : void deleteTask(selected!)) }>
                { selected && (
                    <TaskDetails
                        task={ selected }
                        groupName={ group.name }
                        members={ members }
                        onToggle={ () => list.toggleDone(selected) }
                        onMakeRecurring={ (every, endsAt) => makeRecurring(selected, every, endsAt) }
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
