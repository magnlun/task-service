import { useState } from "react";
import { errorText } from "../api";
import Button from "../ui/Button";
import Field from "../ui/Field";
import Message from "../ui/Message";
import TextInput from "../ui/TextInput";
import PasswordInput from "../ui/PasswordInput";

export default function PasswordForm({ onChange }: { onChange: (current: string, next: string) => Promise<void> }) {
    const [current, setCurrent] = useState("");
    const [next, setNext] = useState("");
    const [again, setAgain] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [done, setDone] = useState(false);

    async function submit(event: SubmitEvent) {
        event.preventDefault();
        setDone(false);
        if (next !== again) return setError("Lösenorden är inte lika.");
        setBusy(true);
        setError("");
        try {
            await onChange(current, next);
            setCurrent(""); setNext(""); setAgain("");
            setDone(true);
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <form onSubmit={(event) => void submit(event.nativeEvent as SubmitEvent)} className="space-y-3">
            <h2 className="text-sm/6 font-semibold">Byt lösenord</h2>
            <Field label="Nuvarande lösenord">
                <PasswordInput className="w-full" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" />
            </Field>
            <Field label="Nytt lösenord">
                <PasswordInput className="w-full" value={next} onChange={(e) => setNext(e.target.value)} required autoComplete="new-password" />
            </Field>
            <Field label="Nytt lösenord igen">
                <PasswordInput className="w-full" value={again} onChange={(e) => setAgain(e.target.value)} required autoComplete="new-password" />
            </Field>
            <Message text={error} error />
            <Message text={done ? "Lösenordet är bytt. Dina andra enheter har loggats ut." : ""} error={false} />
            <Button type="submit" variant="primary" disabled={busy || !current || !next}>Byt lösenord</Button>
        </form>
    );
}