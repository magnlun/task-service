import { useState, type SubmitEvent } from "react";
import { api, errorText } from "../api";
import AuthLayout from "./AuthLayout";
import AuthLink from "./AuthLink";
import Button from "../ui/Button";
import Message from "../ui/Message";
import PasswordInput from "../ui/PasswordInput";

/** The page the emailed link opens: choose a new password. All sessions are logged out when it is set. */
export default function ResetPassword({ uid, token }: { uid: string; token: string }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [done, setDone] = useState(false);

    async function submit(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const password = String(form.get("password"));
        if (password !== String(form.get("again"))) return setError("Lösenorden är inte lika.");
        setBusy(true);
        setError("");
        try {
            await api("/api/password-reset/confirm/", { method: "POST", body: { uid, token, password } });
            setDone(true);
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <AuthLayout
            title="Välj nytt lösenord"
            footer={done ? <AuthLink to="/login">Logga in</AuthLink> : <AuthLink to="/forgot-password">Skicka en ny länk</AuthLink>}
        >
            {done ? (
                <Message className="mt-8 text-center" error={false} text="Lösenordet är bytt. Du är utloggad överallt, logga in med det nya." />
            ) : (
                <form onSubmit={(event) => void submit(event)} className="mt-8 space-y-4">
                    <PasswordInput name="password" placeholder="Nytt lösenord" autoComplete="new-password" required className="w-full" />
                    <PasswordInput name="again" placeholder="Nytt lösenord igen" autoComplete="new-password" required className="w-full" />
                    <Message text={error} />
                    <Button variant="primary" disabled={busy} className="flex w-full justify-center">
                        Spara lösenord
                    </Button>
                </form>
            )}
        </AuthLayout>
    );
}
