import {useState} from "react";
import {errorText} from "../api";
import type {Account} from "../types";
import Button from "./Button";
import Field from "./Field";
import Message from "./Message";
import TextInput from "./TextInput";

interface Props {
    account: Account;
    onSave: (changes: Partial<Account>) => Promise<void>;
}

export default function ProfileForm({ account, onSave }: Props) {
    const [username, setUsername] = useState(account.username);
    const [email, setEmail] = useState(account.email);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [saved, setSaved] = useState(false);
    const changed = username !== account.username || email !== account.email;

    async function submit(event: SubmitEvent) {
        event.preventDefault();
        setBusy(true);
        setError("");
        setSaved(false);
        try {
            await onSave({ username: username.trim(), email: email.trim() });
            setSaved(true);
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
            <Message text={ error } error/>
            <Message text={ saved && !changed ? "Sparat." : "" } error={ false }/>
            <Button type="submit" variant="primary" disabled={ busy || !changed }>Spara</Button>
        </form>
    );
}