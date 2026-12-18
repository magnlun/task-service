import type { SubmitEvent } from "react";
import type { PendingLink } from "../hooks/useAuth";
import { providerLabel } from "../providers";
import AuthLayout from "./AuthLayout";
import AuthLink from "./AuthLink";
import Button from "../ui/Button";
import Message from "../ui/Message";
import Muted from "../ui/Muted";
import PasswordInput from "../ui/PasswordInput";
import ProviderButtons from "./ProviderButtons";
import TextInput from "../ui/TextInput";

interface Props {
    link: PendingLink;
    busy: boolean;
    error: string;
    onLogin: (username: string, password: string) => void;
    onProvider: (providerId: string) => void;
    onCancel: () => void;
}

/**
 * A sign-in with another service whose address an account already has. It is not linked by the address alone:
 * the user logs in to the account (with its password, or a service already linked to it), and then it is linked.
 */
export default function LinkAccount({ link, busy, error, onLogin, onProvider, onCancel }: Props) {
    const label = providerLabel(link.provider);

    function submit(event: SubmitEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        onLogin(String(form.get("username")), String(form.get("password")));
    }

    return (
        <AuthLayout
            title={ `Koppla ${ label } till ditt konto` }
            footer={
                <button type="button" onClick={ onCancel }
                        className="cursor-pointer font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
                    Avbryt
                </button>
            }
        >
            <form onSubmit={ submit } className="mt-8 space-y-4">
                <Muted>
                    Det finns redan ett konto med <strong>{ link.email }</strong>. Logga in på det, så kopplas
                    { " " }{ label }-inloggningen till kontot och du kan logga in med { label } framöver.
                </Muted>
                <TextInput name="username" placeholder="Användarnamn" autoComplete="username" required className="w-full"/>
                <PasswordInput name="password" placeholder="Lösenord" autoComplete="current-password" required
                               className="w-full"/>
                <p className="text-right text-sm/6">
                    <AuthLink to="/forgot-password">Glömt lösenord?</AuthLink>
                </p>
                <Message text={ error }/>
                <Button variant="primary" disabled={ busy } className="flex w-full justify-center">
                    Logga in och koppla
                </Button>
            </form>
            <ProviderButtons busy={ busy } onClick={ onProvider } exclude={ link.provider }/>
        </AuthLayout>
    );
}
