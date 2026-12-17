import {useEffect} from "react";
import Login from "./Login";
import Register from "./Register";
import ResetPassword from "./ResetPassword";
import ForgotPassword from "./ForgotPassword";
import ExternalEmail from "./ExternalEmail";
import CheckEmail from "./CheckEmail";
import ConfirmEmail from "./ConfirmEmail";
import type { AwaitingConfirmation } from "../hooks/useAuth";

interface Props {
    view: "login" | "register" | "forgot" | "reset" | "confirm";
    busy: boolean;
    error: string;
    onLogin: (username: string, password: string) => void;
    onRegister: (username: string, email: string, password: string) => void;
    onClearError: () => void;
    onProvider: (providerId: string) => void;
    /** The uid and token of a password reset link (view "reset") or an email confirmation link (view "confirm") */
    link?: { uid: string; token: string };
    externalNeedsEmail: boolean;
    onExternalEmail: (email: string) => void;
    onExternalCancel: () => void;
    awaiting: AwaitingConfirmation | null;
    onResendConfirmation: () => Promise<void>;
    onStopAwaiting: () => void;
    loggedIn: boolean;
    onSignedIn: (token: string, username: string) => void;
}

/** Everything a logged-out user sees: the login form (at /login) or the register form (at /register) */
export default function AuthPage({
                                     view,
                                     busy,
                                     error,
                                     onLogin,
                                     onRegister,
                                     onClearError,
                                     onProvider,
                                     link,
                                     externalNeedsEmail,
                                     onExternalEmail,
                                     onExternalCancel,
                                     awaiting,
                                     onResendConfirmation,
                                     onStopAwaiting,
                                     loggedIn,
                                     onSignedIn,
                                 }: Props) {
    // An error belongs to the page it happened on
    useEffect(onClearError, [view]); // eslint-disable-line react-hooks/exhaustive-deps
    if (awaiting && view !== "confirm") {
        return (
            <main className="grid min-h-screen place-items-center bg-white px-4 dark:bg-gray-900">
                <CheckEmail awaiting={ awaiting } onResend={ onResendConfirmation } onBack={ onStopAwaiting }/>
            </main>
        );
    }
    if (externalNeedsEmail) {
        return (
            <main className="grid min-h-screen place-items-center bg-white px-4 dark:bg-gray-900">
                <ExternalEmail busy={ busy } error={ error } onSubmit={ onExternalEmail }
                               onCancel={ onExternalCancel }/>
            </main>
        );
    }
    return (
        <main className="grid min-h-screen place-items-center bg-white px-4 dark:bg-gray-900">
            { view === "login" &&
                <Login busy={ busy } error={ error } onLogin={ onLogin } onProvider={ onProvider }/> }
            { view === "register" &&
                <Register busy={ busy } error={ error } onRegister={ onRegister } onProvider={ onProvider }/> }
            { view === "forgot" && <ForgotPassword/> }
            { view === "reset" && link && <ResetPassword uid={ link.uid } token={ link.token }/> }
            { view === "confirm" && link &&
                <ConfirmEmail uid={ link.uid } token={ link.token } loggedIn={ loggedIn } onSignedIn={ onSignedIn }/> }
        </main>
    );
}
