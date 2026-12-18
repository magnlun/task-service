import {useState} from "react";
import {errorText} from "../api";
import type {Account} from "../types";
import Button from "../ui/Button";
import Field from "../ui/Field";
import Message from "../ui/Message";
import TextInput from "../ui/TextInput";

interface Props {
    account: Account;
    /** Resolves to the saved account: a new email is its pendingEmail until confirmed */
    onSave: (changes: Partial<Account>) => Promise<Account>;
}

export default function ProfileForm({ account, onSave }: Props) {
    const [username, setUsername] = useState(account.username);
    const [email, setEmail] = useState(account.email);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [saved, setSaved] = useState("");
    const changed = username !== account.username || email !== account.email;

    async function submit(event: SubmitEvent) {
        event.preventDefault();
        setBusy(true);
        setError("");
        setSaved("");
        try {
            const result = await onSave({ username: username.trim(), email: email.trim() });
            setEmail(result.email); // the field shows the address in use; a new one waits below
            const waiting = result.pendingEmail && result.pendingEmail !== account.pendingEmail;
            setSaved(waiting ? `Vi har skickat en länk till ${ result.pendingEmail }. Öppna den för att byta adress.` : "Sparat.");
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    }

    /** Sending the current address again drops the pending one */
    async function cancelChange() {
        setBusy(true);
        setError("");
        setSaved("");
        try {
            await onSave({ email: account.email });
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <form onSubmit={ (event) => void submit(event.nativeEvent as SubmitEvent) } className="space-y-3">
            <h2 className="text-sm/6 font-semibold">Konto</h2>
            <Field label="Användarnamn">
                <TextInput className="w-full" value={ username } onChange={ (e) => setUsername(e.target.value) }
                           required autoComplete="username"/>
            </Field>
            <Field label="E-post">
                <TextInput className="w-full" type="email" value={ email } onChange={ (e) => setEmail(e.target.value) }
                           autoComplete="email" required={ account.hasPassword }/>
            </Field>
            { account.pendingEmail && (
                <p className="text-sm/6 text-gray-500 dark:text-gray-400">
                    Väntar på bekräftelse: <strong>{ account.pendingEmail }</strong>. Öppna länken i mejlet för att
                    byta.{ " " }
                    <button type="button" disabled={ busy } onClick={ () => void cancelChange() }
                            className="cursor-pointer font-semibold text-indigo-600 hover:text-indigo-500 disabled:opacity-50 dark:text-indigo-400">
                        Avbryt bytet
                    </button>
                </p>
            ) }
            <Message text={ error } error/>
            <Message text={ !changed ? saved : "" } error={ false }/>
            <Button type="submit" variant="primary" disabled={ busy || !changed }>Spara</Button>
        </form>
    );
}