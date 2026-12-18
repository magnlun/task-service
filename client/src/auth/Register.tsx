import {type SubmitEvent, useState} from "react";
import AuthLayout from "./AuthLayout";
import AuthLink from "./AuthLink";
import Button from "../ui/Button";
import Message from "../ui/Message";
import TextInput from "../ui/TextInput";
import PasswordInput from "../ui/PasswordInput";
import ProviderButtons from "./ProviderButtons";

interface Props {
    busy: boolean;
    error: string;
    onRegister: (username: string, email: string, password: string) => void;
    onProvider: (providerId: string) => void;
}

export default function Register({ busy, error, onRegister, onProvider }: Props) {
    const [mismatch, setMismatch] = useState(false);

    function submit(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const password = String(form.get("password"));
        const same = password === String(form.get("confirm"));
        setMismatch(!same);
        if (same) {
            onRegister(String(form.get("username")), String(form.get("email")).trim(), password);
        }
    }

    return (
        <AuthLayout
            title="Skapa konto"
            footer={
                <>
                    Har du redan ett konto? <AuthLink to="/login">Logga in</AuthLink>
                </>
            }
        >
            <form onSubmit={ submit } className="mt-8 space-y-4">
                <TextInput
                    name="username"
                    placeholder="Användarnamn"
                    autoComplete="username"
                    maxLength={ 150 }
                    required
                    className="w-full"
                />
                <TextInput
                    name="email"
                    type="email"
                    placeholder="E-post"
                    autoComplete="email"
                    maxLength={ 254 }
                    required
                    className="w-full"
                />
                <PasswordInput
                    name="password"
                    placeholder="Lösenord"
                    autoComplete="new-password"
                    required
                    className="w-full"
                />
                <PasswordInput
                    name="confirm"
                    placeholder="Upprepa lösenordet"
                    autoComplete="new-password"
                    required
                    className="w-full"
                />
                <Message text={ mismatch ? "Lösenorden är inte lika." : error }/>
                <Button variant="primary" disabled={ busy } className="flex w-full justify-center">
                    Skapa konto
                </Button>
            </form>
            <ProviderButtons busy={ busy } onClick={ onProvider }/>
        </AuthLayout>
    );
}
