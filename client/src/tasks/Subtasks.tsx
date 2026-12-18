import { XMarkIcon } from "@heroicons/react/24/outline";
import { useState, type KeyboardEvent, type SubmitEvent } from "react";
import { classNames } from "../classNames";
import type { SubtaskData } from "../types";
import Button from "../ui/Button";
import Checkbox from "../ui/Checkbox";
import SubtaskAssignee from "./SubtaskAssignee";
import TextInput from "../ui/TextInput";

interface Props {
    subtasks: SubtaskData[];
    /** The usernames of the group, or null while they load */
    members: string[] | null;
    /** Resolves to true if it was saved */
    onAdd: (title: string) => Promise<boolean>;
    onToggle: (subtask: SubtaskData) => void;
    onRename: (subtask: SubtaskData, title: string) => void;
    /** null: nobody */
    onAssign: (subtask: SubtaskData, username: string | null) => void;
    onDelete: (subtask: SubtaskData) => void;
}

/** A checklist of steps. Click a title to rename it: Enter saves, Escape cancels. */
export default function Subtasks({ subtasks, members, onAdd, onToggle, onRename, onAssign, onDelete }: Props) {
    const [title, setTitle] = useState("");
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);

    async function add(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!title.trim()) return;
        setBusy(true);
        if (await onAdd(title.trim())) setTitle(""); // kept on failure, so it can be sent again
        setBusy(false);
    }

    function finishEdit(subtask: SubtaskData) {
        const next = editing?.title.trim();
        setEditing(null);
        if (next && next !== subtask.title) onRename(subtask, next);
    }

    function onEditKey(event: KeyboardEvent<HTMLInputElement>, subtask: SubtaskData) {
        if (event.key === "Enter") finishEdit(subtask);
        if (event.key === "Escape") {
            event.stopPropagation(); // not the panel's Escape, which closes it
            setEditing(null);
        }
    }

    const done = subtasks.filter((s) => s.done).length;

    return (
        <div className="space-y-2">
            { subtasks.length > 0 && (
                <>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{ done } av { subtasks.length } klara</p>
                    <ul className="space-y-1">
                        { subtasks.map((subtask) => (
                            <li key={ subtask.id } className="group flex items-center gap-x-2">
                                <Checkbox checked={ subtask.done } title={ "Klar: " + subtask.title }
                                          onChange={ () => onToggle(subtask) }/>
                                { editing?.id === subtask.id ? (
                                    <TextInput
                                        autoFocus
                                        aria-label="Byt namn på deluppgift"
                                        value={ editing.title }
                                        maxLength={ 200 }
                                        onChange={ (e) => setEditing({ id: subtask.id, title: e.target.value }) }
                                        onBlur={ () => finishEdit(subtask) }
                                        onKeyDown={ (e) => onEditKey(e, subtask) }
                                        className="min-w-0 flex-1"
                                    />
                                ) : (
                                    <button
                                        type="button"
                                        title="Byt namn"
                                        onClick={ () => setEditing({ id: subtask.id, title: subtask.title }) }
                                        className={ classNames(
                                            "min-w-0 flex-1 cursor-text py-1 text-left break-words",
                                            subtask.done ? "text-gray-400 line-through dark:text-gray-500" : "",
                                        ) }
                                    >
                                        { subtask.title }
                                    </button>
                                ) }
                                <SubtaskAssignee
                                    value={ subtask.assignee }
                                    members={ members }
                                    label={ subtask.title }
                                    onChange={ (username) => onAssign(subtask, username) }
                                />
                                <button
                                    type="button"
                                    onClick={ () => onDelete(subtask) }
                                    className="rounded-md p-1 text-gray-400 hover:text-red-600 focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 dark:hover:text-red-400"
                                >
                                    <span className="sr-only">Ta bort { subtask.title }</span>
                                    <XMarkIcon aria-hidden="true" className="size-4"/>
                                </button>
                            </li>
                        )) }
                    </ul>
                </>
            ) }
            <form onSubmit={ add } className="flex gap-x-2">
                <TextInput
                    aria-label="Ny deluppgift"
                    value={ title }
                    onChange={ (e) => setTitle(e.target.value) }
                    placeholder="Lägg till deluppgift"
                    maxLength={ 200 }
                    className="min-w-0 flex-1"
                />
                <Button disabled={ busy || !title.trim() } className="shrink-0">Lägg till</Button>
            </form>
        </div>
    );
}
