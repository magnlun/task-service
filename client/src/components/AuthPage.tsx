import {useEffect} from "react";
import Login from "./Login";
import Register from "./Register";
import ResetPassword from "./ResetPassword";
import ForgotPassword from "./ForgotPassword";
import ExternalEmail from "./ExternalEmail";

interface Props {
    view: "login" | "register" | "forgot" | "reset";
    busy: boolean;
    error: string;
    onLogin: (username: string, password: string) => void;
    onRegister: (username: string, email: string, password: string) => void;
    onClearError: () => void;
    onProvider: (providerId: string) => void;
    reset?: { uid: string; token: string };
    externalNeedsEmail: boolean;
    onExternalEmail: (email: string) => void;
    onExternalCancel: () => void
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
                                     reset,
                                     externalNeedsEmail,
                                     onExternalEmail,
                                     onExternalCancel
                                 }: Props) {
    // An error belongs to the page it happened on
    useEffect(onClearError, [view]); // eslint-disable-line react-hooks/exhaustive-deps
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
            { view === "reset" && reset && <ResetPassword uid={ reset.uid } token={ reset.token }/> }
        </main>
    );
}
