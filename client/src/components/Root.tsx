import {useNavigate, useRouterState} from "@tanstack/react-router";
import {useEffect} from "react";
import {useAuth} from "../hooks/useAuth";
import {useLiveSession} from "../hooks/useLiveSession";
import AuthPage from "./AuthPage";
import ConnectingScreen from "./ConnectingScreen";
import SignedIn from "./SignedIn";

/**
 * The root of every route. Before login the login page is shown, or the register page at /register,
 * and for any other address too, so a deep link works after logging in.
 */
export default function Root() {
    const auth = useAuth();
    const live = useLiveSession(auth.token, { username: auth.username, onAuthFailed: auth.forget });
    const path = useRouterState({ select: (state) => state.location.pathname });
    const navigate = useNavigate();
    const onAuthPath = path === "/login" || path === "/register" || path === "/forgot-password";
    const resetLink = /^\/reset-password\/([^/]+)\/([^/]+)$/.exec(path);
    useEffect(() => {
        if (auth.token !== null && onAuthPath) void navigate({ to: "/", replace: true });
    }, [auth.token, onAuthPath, navigate]);

    if (auth.token === null || resetLink) {
        return (
            <AuthPage
                view={ resetLink ? "reset" : path === "/register" ? "register" : path === "/forgot-password" ? "forgot" : "login" }
                reset={ resetLink ? { uid: resetLink[1], token: resetLink[2] } : undefined }
                busy={ auth.busy }
                error={ auth.error }
                onLogin={ auth.login }
                onRegister={ auth.register }
                onClearError={ auth.clearError }
                onProvider={auth.loginWithProvider}
                externalNeedsEmail={auth.pendingExternal}
                onExternalEmail={auth.completeExternal}
                onExternalCancel={auth.cancelExternal}
            />
        );
    }
    if (!live.hasConnected) return <ConnectingScreen onCancel={ auth.logout }/>;
    return <SignedIn token={ auth.token } username={ auth.username } live={ live } onLogout={ auth.logout }
                     onRenamed={ auth.rename }/>;
}
