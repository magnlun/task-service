import type { SubmitEvent } from "react";
import AuthLayout from "./AuthLayout";
import Button from "../ui/Button";
import Message from "../ui/Message";
import Muted from "../ui/Muted";
import TextInput from "../ui/TextInput";

interface Props {
    busy: boolean;
    error: string;
    onSubmit: (email: string) => void;
    onCancel: () => void;
}

export default function ExternalEmail({ busy, error, onSubmit, onCancel }: Props) {
    function submit(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        onSubmit(String(new FormData(event.currentTarget).get("email")).trim());
    }

    return (
        <AuthLayout
            title="Vilken e-postadress vill du använda?"
            footer={
                <button type="button" onClick={onCancel} className="cursor-pointer font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
                    Tillbaka till inloggning
                </button>
            }
        >
            <form onSubmit={submit} className="mt-8 space-y-4">
                <Muted>Din inloggning lämnade ingen e-postadress vi kan använda. Skriv den du vill ha kontot på.</Muted>
                <TextInput name="email" type="email" placeholder="E-post" autoComplete="email" maxLength={254} required className="w-full" />
                <Message text={error} />
                <Button variant="primary" disabled={busy} className="flex w-full justify-center">
                    Skapa konto
                </Button>
            </form>
        </AuthLayout>
    );
}