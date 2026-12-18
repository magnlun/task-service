import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from "@headlessui/react";
import { useState } from "react";
import type { Scope } from "../types";
import Button from "../ui/Button";
import Muted from "../ui/Muted";

export interface ScopeOption {
    value: Scope;
    label: string;
    description: string;
}

interface Props {
    open: boolean;
    title: string;
    description: string;
    options: ScopeOption[];
    confirmLabel: string;
    /** Red confirm button, for things that remove something */
    danger?: boolean;
    onConfirm: (scope: Scope) => void;
    onCancel: () => void;
}

/** Asks how far a change reaches: this task only, this and the coming ones, or the whole series. */
export default function ScopeDialog({ open, title, description, options, confirmLabel, danger, onConfirm, onCancel }: Props) {
    // The first option is the one that reaches least. It is chosen when the dialog opens.
    const [scope, setScope] = useState<Scope>(options[0].value);

    return (
        <Dialog open={open} onClose={onCancel} className="relative z-50">
            <DialogBackdrop transition className="fixed inset-0 bg-gray-500/75 transition-opacity data-closed:opacity-0 dark:bg-black/60" />
            <div className="fixed inset-0 flex items-end justify-center p-4 sm:items-center">
                <DialogPanel className="w-full max-w-md rounded-lg bg-white p-6 text-gray-900 shadow-xl dark:bg-gray-900 dark:text-white dark:outline dark:-outline-offset-1 dark:outline-white/10">                    <DialogTitle className="text-base/7 font-semibold">{title}</DialogTitle>
                    <Muted className="mt-1">{description}</Muted>
                    <fieldset className="mt-4 space-y-2">
                        <legend className="sr-only">Omfattning</legend>
                        {options.map((option) => (
                            <label
                                key={option.value}
                                className="flex cursor-pointer items-start gap-x-3 rounded-md p-3 outline-1 -outline-offset-1 outline-gray-300 has-checked:bg-indigo-50 has-checked:outline-indigo-600 dark:outline-white/10 dark:has-checked:bg-indigo-500/10 dark:has-checked:outline-indigo-400"
                            >
                                <input
                                    type="radio"
                                    name="scope"
                                    value={option.value}
                                    checked={scope === option.value}
                                    onChange={() => setScope(option.value)}
                                    className="mt-1 size-4 accent-indigo-600"
                                />
                                <span>
                  <span className="block text-sm/6 font-medium">{option.label}</span>
                  <span className="block text-sm/6 text-gray-500 dark:text-gray-400">{option.description}</span>
                </span>
                            </label>
                        ))}
                    </fieldset>
                    <div className="mt-6 flex justify-end gap-x-3">
                        <Button type="button" onClick={onCancel}>
                            Avbryt
                        </Button>
                        <Button type="button" variant={danger ? "danger" : "primary"} onClick={() => onConfirm(scope)}>
                            {confirmLabel}
                        </Button>
                    </div>
                </DialogPanel>
            </div>
        </Dialog>
    );
}