import { useId, useState } from "react";
import Message from "../ui/Message";
import Tooltip from "../ui/Tooltip";

interface Props {
    name: string;
    /** Saves the new name. Resolves to true if it was saved; otherwise the field stays open. */
    onRename: (name: string) => Promise<boolean>;
}

const MAX_LENGTH = 200;

/**
 * The group's name as the page heading. Click it to rename: Enter or leaving the field saves, Escape cancels.
 * An empty name is not saved: the field stays open and says why.
 */
export default function GroupName({ name, onRename }: Props) {
    const [draft, setDraft] = useState<string | null>(null); // null: not editing
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const errorId = useId();

    function cancel() {
        setDraft(null);
        setError("");
    }

    async function save() {
        if (draft === null || busy) return;
        const next = draft.trim();
        if (!next) {
            setError("Gruppen måste ha ett namn.");
            return;
        }
        if (next === name) {
            cancel(); // nothing to save
            return;
        }
        setBusy(true);
        const saved = await onRename(next);
        setBusy(false);
        if (saved) setDraft(null);
    }

    const heading = "min-w-0 text-2xl/9 font-bold tracking-tight";
    if (draft === null) {
        return (
            <h1 className={ heading }>
                <Tooltip label="Byt namn">
                    <button type="button" onClick={ () => setDraft(name) }
                            className="-mx-1 cursor-text rounded-md px-1 text-left break-words hover:bg-gray-100 dark:hover:bg-white/10">
                        { name }
                    </button>
                </Tooltip>
            </h1>
        );
    }
    return (
        <div className="min-w-0 flex-1">
            <h1 className={ heading }>
                <input
                    autoFocus
                    aria-label="Gruppens namn"
                    aria-invalid={ error ? true : undefined }
                    aria-describedby={ error ? errorId : undefined }
                    value={ draft }
                    maxLength={ MAX_LENGTH }
                    disabled={ busy }
                    onChange={ (e) => {
                        setDraft(e.target.value);
                        setError("");
                    } }
                    onFocus={ (e) => e.target.select() }
                    onBlur={ () => void save() }
                    onKeyDown={ (e) => {
                        if (e.key === "Enter") void save();
                        if (e.key === "Escape") cancel();
                    } }
                    className={ `-mx-1 w-full rounded-md bg-white px-1 outline-2 disabled:opacity-50 dark:bg-white/5 ${
                        error ? "outline-red-600 dark:outline-red-400" : "outline-indigo-600 dark:outline-indigo-500" }` }
                />
            </h1>
            <div id={ errorId }><Message text={ error } className="mt-1"/></div>
        </div>
    );
}
