import {useState} from "react";
import type {useGroupTasks} from "../hooks/useGroupTasks";
import {FLOW_MAX_TASKS} from "./task-data";
import { Temporal } from "temporal-polyfill";
import Message from "../ui/Message";
import Muted from "../ui/Muted";
import TaskSection from "./TaskSection";

interface Props {
    list: ReturnType<typeof useGroupTasks>;
    selectedId: string | null;
    onOpen: (taskId: string) => void;
    /** Whether finished tasks are shown (the user's setting; ShowDoneButton in the group header changes it) */
    showDone: boolean;
}

/**
 * What there is to do: first the tasks without a date, then the dated ones, the most urgent first.
 * Overdue tasks come first among those. Done tasks are hidden unless asked for.
 */
export default function FlowTasks({ list, selectedId, onOpen, showDone }: Props) {
    const { tasks, error, toggleDone } = list;
    const shown = tasks?.filter((t) => showDone || t.status !== "done") ?? [];
    const undated = shown.filter((t) => !t.dueDate);
    const allDated = shown
        .filter((t) => t.dueDate)
        .sort((a, b) => Temporal.Instant.compare(a.dueDate!, b.dueDate!));
    // Overdue tasks sort first, so they always count towards the limit
    const dated = allDated.slice(0, FLOW_MAX_TASKS);
    const hidden = allDated.length - dated.length;

    return (
        <section>
            <Message text={ error } className="mt-4"/>
            { tasks === null && !error && <Muted className="mt-4">Laddar…</Muted> }
            { tasks !== null && shown.length === 0 && <Muted className="mt-4">Inget att göra.</Muted> }
            <TaskSection title="" tasks={ undated } selectedId={ selectedId } onToggle={ toggleDone }
                         onOpen={ (t) => onOpen(t.id) }/>
            <TaskSection
                title=""
                tasks={ dated }
                selectedId={ selectedId }
                onToggle={ toggleDone }
                onOpen={ (t) => onOpen(t.id) }
            />
            {hidden > 0 && <Muted className="mt-4">{hidden} fler uppgifter finns längre fram.</Muted>}
        </section>
    );
}
