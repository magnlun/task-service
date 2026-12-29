import { Dialog, DialogBackdrop, DialogPanel, DialogTitle } from "@headlessui/react";
import { useState } from "react";
import { errorText } from "../api";
import type { Account } from "../types";
import Button from "../ui/Button";
import Field from "../ui/Field";
import Message from "../ui/Message";
import Muted from "../ui/Muted";
import PasswordInput from "../ui/PasswordInput";
import TextInput from "../ui/TextInput";

interface Props {
    account: Account;
    /** The password, or the username for an account without one. Throws if the server says no. */
    onDelete: (proof: string) => Promise<void>;
    onDeleted: () => void;
}

export default function DeleteAccount({ account, onDelete, onDeleted }: Props) {
    const [open, setOpen] = useState(false);
    const [proof, setProof] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    function show() {
        setProof("");
        setError("");
        setOpen(true);
    }

    function close() {
        if (!busy) setOpen(false);
    }

    async function submit(event: SubmitEvent) {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
            await onDelete(proof);
        } catch (err) {
            setError(errorText(err));
            setBusy(false);
            return;
        }
        onDeleted();
    }

    return (
        <div>
            <h2 className="text-sm/6 font-semibold">Ta bort konto</h2>
            <Muted className="mb-2">Kontot tas bort för gott. Det går inte att ångra.</Muted>
            <Button type="button" variant="danger" onClick={show}>Ta bort konto</Button>

            <Dialog open={open} onClose={close} className="relative z-50">
                <DialogBackdrop className="fixed inset-0 bg-gray-500/75 dark:bg-black/60" />
                <div className="fixed inset-0 flex items-center justify-center overflow-y-auto p-4">
                    <DialogPanel className="w-full max-w-md rounded-lg bg-white p-6 text-gray-900 shadow-xl dark:bg-gray-900 dark:text-white dark:outline dark:-outline-offset-1 dark:outline-white/10">
                        <DialogTitle className="text-base/7 font-semibold">Ta bort kontot {account.username}?</DialogTitle>
                        <Muted className="mt-2">
                            Grupper där du är ensam medlem tas bort med alla uppgifter. Du lämnar övriga grupper, och
                            dina uppgifter där blir utan ansvarig. Det går inte att ångra.
                        </Muted>
                        <form onSubmit={(event) => void submit(event.nativeEvent as SubmitEvent)} className="mt-4 space-y-3">
                            {account.hasPassword ? (
                                <Field label="Lösenord">
                                    <PasswordInput className="w-full" value={proof} onChange={(e) => setProof(e.target.value)}
                                                   required autoFocus autoComplete="current-password" />
                                </Field>
                            ) : (
                                <Field label={`Skriv ditt användarnamn (${account.username}) för att bekräfta`}>
                                    <TextInput className="w-full" value={proof} onChange={(e) => setProof(e.target.value)}
                                               required autoFocus autoComplete="off" />
                                </Field>
                            )}
                            <Message text={error} error />
                            <div className="flex justify-end gap-x-3">
                                <Button type="button" disabled={busy} onClick={close}>Avbryt</Button>
                                <Button type="submit" variant="danger" disabled={busy || !proof}>Ta bort konto</Button>
                            </div>
                        </form>
                    </DialogPanel>
                </div>
            </Dialog>
        </div>
    );
}
