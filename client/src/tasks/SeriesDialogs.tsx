import type { Scope } from "../types";
import ScopeDialog from "./ScopeDialog";

interface Props {
    open: boolean;
    onConfirm: (scope: Scope) => void;
    onCancel: () => void;
}

/** Asked when assignee or due date of a task in a series is changed */
export function EditScopeDialog({ open, onConfirm, onCancel }: Props) {
    return (
        <ScopeDialog
            open={open}
            title="Ändra återkommande uppgift"
            description="Uppgiften är en del av en serie. Vad ska ändringen gälla?"
            confirmLabel="Spara"
            options={[
                { value: "this", label: "Bara den här uppgiften", description: "Övriga tillfällen ändras inte." },
                { value: "future", label: "Den här och alla kommande", description: "Serien delas i två: tidigare tillfällen behåller sina värden." },
                { value: "all", label: "Alla i serien", description: "Gäller även tidigare och kommande tillfällen." },
            ]}
            onConfirm={onConfirm}
            onCancel={onCancel}
        />
    );
}

/** Asked when a task in a series is deleted */
export function DeleteScopeDialog({ open, onConfirm, onCancel }: Props) {
    return (
        <ScopeDialog
            open={open}
            title="Ta bort återkommande uppgift"
            description="Uppgiften är en del av en serie. Vad ska tas bort?"
            confirmLabel="Ta bort"
            danger
            options={[
                { value: "this", label: "Bara den här uppgiften", description: "Övriga tillfällen finns kvar." },
                { value: "future", label: "Den här och alla kommande", description: "Serien tar slut dagen innan den här." },
                { value: "all", label: "Hela serien", description: "Alla tillfällen tas bort, även tidigare." },
            ]}
            onConfirm={onConfirm}
            onCancel={onCancel}
        />
    );
}