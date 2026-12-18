import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../api";
import AuthLayout from "./AuthLayout";
import AuthLink from "./AuthLink";
import Message from "../ui/Message";
import Muted from "../ui/Muted";

type Answer = { kind: "signup"; token: string; username: string } | { kind: "change"; email: string };

interface Props {
    uid: string;
    token: string;
    loggedIn: boolean;
    onSignedIn: (token: string, username: string) => void;
}

/** The page the link in the mail opens. A new account is confirmed and signed in; a changed address starts being used. */
export default function ConfirmEmail({ uid, token, loggedIn, onSignedIn }: Props) {
    const navigate = useNavigate();
    const [error, setError] = useState("");
    const [changedTo, setChangedTo] = useState("");
    // A link works once, so it must not be sent twice (React runs effects twice in development)
    const sentFor = useRef("");

    useEffect(() => {
        if (sentFor.current === token) return;
        sentFor.current = token;
        api<Answer>("/api/confirm-email/", { method: "POST", body: { uid, token } })
            .then((res) => {
                if (res.kind === "signup") {
                    onSignedIn(res.token, res.username);
                    void navigate({ to: "/", replace: true });
                } else {
                    setChangedTo(res.email);
                }
            })
            .catch((err) => setError(errorText(err)));
    }, [uid, token, onSignedIn, navigate]);

    const back = loggedIn ? <AuthLink to="/settings">Till inställningarna</AuthLink> : <AuthLink to="/login">Logga in</AuthLink>;
    return (
        <AuthLayout title="Bekräfta e-postadress" footer={ back }>
            <div className="mt-8 text-center">
                { error ? <Message text={ error }/>
                    : changedTo ? <Message error={ false } text={ `Klart! Ditt konto använder nu ${ changedTo }.` }/>
                        : <Muted>Bekräftar…</Muted> }
                { error && <Muted className="mt-4">Logga in för att få en ny länk, eller byt adress igen under Inställningar.</Muted> }
            </div>
        </AuthLayout>
    );
}
