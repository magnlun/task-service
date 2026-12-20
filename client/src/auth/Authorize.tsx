import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import AuthLayout from "./AuthLayout";
import Button from "../ui/Button";
import Message from "../ui/Message";
import Muted from "../ui/Muted";

interface Props {
    token: string;
    username: string;
    /** Sign in as someone else: logs out, and the login page shows here */
    onSwitchUser: () => void;
}

type Check = { clientName: string; redirectHost: string } | { redirectTo: string } | { error: string };

/**
 * /authorize: an MCP client (an AI assistant) asks to act as the user (OAuth, see server/mcpserver/oauth.py).
 * Root shows the ordinary login here first, so the user signs in exactly as in the app. Then this page
 * asks whether the client may, and sends the browser back to the client with the answer.
 */
export default function Authorize({ token, username, onSwitchUser }: Props) {
    // The OAuth parameters exactly as the client sent them
    const [params] = useState(() => Object.fromEntries(new URLSearchParams(window.location.search)));
    const [check, setCheck] = useState<Check | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [left, setLeft] = useState(false);

    useEffect(() => {
        api<Check>(`/api/oauth/authorize/?${new URLSearchParams(params)}`, { token })
            .then(setCheck)
            .catch((err) => setCheck({ error: errorText(err) }));
    }, [params, token]);

    // The request is wrong in a way the client should hear about: back to it at once
    useEffect(() => {
        if (check && "redirectTo" in check) leave(check.redirectTo);
    }, [check]);

    function leave(url: string) {
        setLeft(true);
        window.location.assign(url);
    }

    async function answer(approve: boolean) {
        setBusy(true);
        setError("");
        try {
            const res = await api<{ redirectTo: string }>("/api/oauth/authorize/", {
                token,
                method: "POST",
                body: { ...params, approve },
            });
            leave(res.redirectTo);
        } catch (err) {
            setError(errorText(err));
            setBusy(false);
        }
    }

    const footer = (
        <button type="button" onClick={ onSwitchUser }
                className="cursor-pointer font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
            Inte { username }? Logga in som någon annan
        </button>
    );

    let body;
    if (left) {
        body = <Muted className="mt-8 text-center">Klart. Du kan stänga det här fönstret och gå tillbaka till programmet.</Muted>;
    } else if (check === null || "redirectTo" in check) {
        body = <Muted className="mt-8 text-center">Kontrollerar…</Muted>;
    } else if ("error" in check) {
        body = <Message className="mt-8 text-center" text={ check.error }/>;
    } else {
        body = (
            <div className="mt-8 space-y-4">
                <Muted>
                    <strong>{ check.clientName }</strong> vill komma åt dina uppgifter som <strong>{ username }</strong>.
                    Det kan då göra allt du kan göra i appen: se, skapa, ändra och ta bort uppgifter och grupper,
                    bjuda in medlemmar och ändra dina inställningar.
                </Muted>
                <Muted>
                    Svaret skickas till <strong>{ check.redirectHost }</strong>. Godkänn bara om du själv
                    startade inloggningen från programmet. Åtkomsten upphör när du loggar ut överallt.
                </Muted>
                <div className="flex gap-x-3">
                    <Button variant="primary" disabled={ busy } onClick={ () => void answer(true) }
                            className="flex-1">Godkänn</Button>
                    <Button disabled={ busy } onClick={ () => void answer(false) } className="flex-1">Neka</Button>
                </div>
                <Message text={ error }/>
            </div>
        );
    }

    return (
        <main className="grid min-h-screen place-items-center bg-white px-4 dark:bg-gray-900">
            <AuthLayout title="Ge åtkomst" footer={ left ? null : footer }>{ body }</AuthLayout>
        </main>
    );
}
