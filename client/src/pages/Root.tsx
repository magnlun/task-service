import {useNavigate, useRouterState} from "@tanstack/react-router";
import {useEffect} from "react";
import {useAuth} from "../hooks/useAuth";
import {useLiveSession} from "../hooks/useLiveSession";
import AuthPage from "../auth/AuthPage";
import Authorize from "../auth/Authorize";
import ConnectingScreen from "../shell/ConnectingScreen";
import SignedIn from "../shell/SignedIn";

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
    const confirmLink = /^\/confirm-email\/([^/]+)\/([^/]+)$/.exec(path); // shown logged in too: a changed address
    const link = resetLink ?? confirmLink;
    useEffect(() => {
        if (auth.token !== null && onAuthPath) void navigate({ to: "/", replace: true });
    }, [auth.token, onAuthPath, navigate]);

    if (auth.token === null || link) {
        return (
            <AuthPage
                view={ resetLink ? "reset" : confirmLink ? "confirm" : path === "/register" ? "register" : path === "/forgot-password" ? "forgot" : "login" }
                link={ link ? { uid: link[1], token: link[2] } : undefined }
                busy={ auth.busy }
                error={ auth.error }
                onLogin={ auth.login }
                onRegister={ auth.register }
                onClearError={ auth.clearError }
                onProvider={auth.loginWithProvider}
                externalNeedsEmail={auth.pendingExternal}
                onExternalEmail={auth.completeExternal}
                onExternalCancel={auth.cancelExternal}
                awaiting={ auth.awaiting }
                onResendConfirmation={ auth.resendConfirmation }
                onStopAwaiting={ auth.stopAwaiting }
                loggedIn={ auth.token !== null }
                onSignedIn={ auth.signedIn }
                pendingLink={ auth.pendingLink }
                onCancelLink={ auth.cancelLink }
            />
        );
    }
    // An MCP client signing in: the login above, then only the question whether it may (not the app)
    if (path === "/authorize") return <Authorize token={ auth.token } username={ auth.username } onSwitchUser={ auth.logout }/>;
    if (!live.hasConnected) return <ConnectingScreen onCancel={ auth.logout }/>;
    return <SignedIn token={ auth.token } username={ auth.username } live={ live } onLogout={ auth.logout }
                     onRenamed={ auth.rename }/>;
}
