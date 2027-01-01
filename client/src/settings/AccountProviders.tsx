import { useState } from "react";
import { errorText } from "../api";
import { providers } from "../providers";
import type { Account } from "../types";
import Button from "../ui/Button";
import Message from "../ui/Message";
import Muted from "../ui/Muted";

interface Props {
    account: Account;
    onLink: (providerId: string) => Promise<void>;
    onUnlink: (providerId: string) => Promise<void>;
}

export default function AccountProviders({ account, onLink, onUnlink }: Props) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    if (providers.length === 0) return null;
    const canLeave = account.hasPassword || account.identities.length > 1; // there must be another way in

    async function run(action: () => Promise<void>, lock = true) {
        if (lock) setBusy(true);
        setError("");
        try {
            await action();
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <div>
            <h2 className="text-sm/6 font-semibold">Inloggning med andra tjänster</h2>
            <Muted className="mb-2">Koppla ett konto så kan du logga in med det i stället för lösenord.</Muted>
            <ul className="space-y-2">
                {providers.map(({ id, label, restartable, Icon }) => {
                    const linked = account.identities.includes(id);
                    return (
                        <li key={id} className="flex items-center gap-x-3">
                            <Icon className="size-5 shrink-0" />
                            <span className="flex-1">{label}</span>
                            {linked ? (
                                canLeave && (
                                    <Button type="button" disabled={busy} onClick={() => void run(() => onUnlink(id))}>
                                        Koppla från
                                    </Button>
                                )
                            ) : (
                                <Button type="button" disabled={busy} onClick={() => void run(() => onLink(id), !restartable)}>
                                    Koppla
                                </Button>
                            )}
                        </li>
                    );
                })}
            </ul>
            <Message text={error} error />
        </div>
    );
}