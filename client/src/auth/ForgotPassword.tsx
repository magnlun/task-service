import { useState, type SubmitEvent } from "react";
import { api, errorText } from "../api";
import AuthLayout from "./AuthLayout";
import AuthLink from "./AuthLink";
import Button from "../ui/Button";
import Message from "../ui/Message";
import Muted from "../ui/Muted";
import TextInput from "../ui/TextInput";

/** Asks for an email address and has the server mail a link for choosing a new password */
export default function ForgotPassword() {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [sent, setSent] = useState(false);

    async function submit(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        const email = String(new FormData(event.currentTarget).get("email"));
        setBusy(true);
        setError("");
        try {
            await api("/api/password-reset/", { method: "POST", body: { email } });
            setSent(true);
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <AuthLayout title="Glömt lösenord" footer={<AuthLink to="/login">Tillbaka till inloggning</AuthLink>}>
            {sent ? (
                // The same answer whether or not the address has an account, so nobody can find out who is a user
                <Message className="mt-8 text-center" error={false} text="Om adressen hör till ett konto har vi skickat ett mejl med en länk för att välja ett nytt lösenord. Länken gäller i en timme." />
            ) : (
                <form onSubmit={(event) => void submit(event)} className="mt-8 space-y-4">
                    <Muted>Skriv e-postadressen som är kopplad till ditt konto, så mejlar vi en länk.</Muted>
                    <TextInput name="email" type="email" placeholder="E-post" autoComplete="email" required className="w-full" />
                    <Message text={error} />
                    <Button variant="primary" disabled={busy} className="flex w-full justify-center">
                        Skicka länk
                    </Button>
                </form>
            )}
        </AuthLayout>
    );
}
