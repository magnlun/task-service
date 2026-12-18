import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../api";
import type { AwaitingConfirmation } from "../hooks/useAuth";
import AuthLayout from "./AuthLayout";
import Button from "../ui/Button";
import Message from "../ui/Message";
import Muted from "../ui/Muted";

interface Props {
    awaiting: AwaitingConfirmation;
    /** Mails the link again. Throws if the server says no. */
    onResend: () => Promise<void>;
    onBack: () => void;
}

/** After signing up, or logging in to an account that is not confirmed yet: open the link in the mail */
export default function CheckEmail({ awaiting, onResend, onBack }: Props) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [sent, setSent] = useState(false);
    const navigate = useNavigate();

    function back() {
        onBack();
        void navigate({ to: "/login" });
    }

    async function resend() {
        setBusy(true);
        setError("");
        setSent(false);
        try {
            await onResend();
            setSent(true);
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <AuthLayout
            title="Bekräfta din e-postadress"
            footer={
                <button type="button" onClick={ back }
                        className="cursor-pointer font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
                    Tillbaka till inloggning
                </button>
            }
        >
            <div className="mt-8 space-y-4 text-center">
                <Muted>
                    { awaiting.email
                        ? <>Vi har skickat ett mejl till <strong>{ awaiting.email }</strong>.</>
                        : "Vi har skickat ett mejl till adressen på ditt konto." }
                    { " " }Öppna länken i det för att aktivera kontot. Länken gäller i ett dygn.
                </Muted>
                <Muted>Hittar du inte mejlet? Titta i skräpposten.</Muted>
                { awaiting.credentials && (
                    <Button disabled={ busy } onClick={ () => void resend() } className="flex w-full justify-center">
                        Skicka mejlet igen
                    </Button>
                ) }
                <Message text={ error }/>
                <Message text={ sent ? "Ett nytt mejl är skickat." : "" } error={ false }/>
            </div>
        </AuthLayout>
    );
}
