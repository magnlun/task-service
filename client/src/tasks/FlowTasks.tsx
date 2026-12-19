import {useState} from "react";
import {FLOW_MAX_TASKS, type useGroupTasks} from "../hooks/useGroupTasks";
import { Temporal } from "temporal-polyfill";
import Button from "../ui/Button";
import Message from "../ui/Message";
import Muted from "../ui/Muted";
import TaskSection from "./TaskSection";

interface Props {
    list: ReturnType<typeof useGroupTasks>;
    selectedId: string | null;
    onOpen: (taskId: string) => void;
    /** Whether finished tasks are shown (the user's setting) */
    showDone: boolean;
    onShowDone: (show: boolean) => void;
}

/**
 * What there is to do: first the tasks without a date, then the dated ones, the most urgent first.
 * Overdue tasks come first among those. Done tasks are hidden unless asked for.
 */
export default function FlowTasks({ list, selectedId, onOpen, showDone, onShowDone }: Props) {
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
            <div className="mt-4 flex items-center justify-between gap-x-4">
                <Button onClick={ () => onShowDone(!showDone) } aria-pressed={ showDone } className="shrink-0">
                    { showDone ? "Dölj klara" : "Visa klara" }
                </Button>
            </div>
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
