import {useMatch, useNavigate, useRouterState} from "@tanstack/react-router";
import {useEffect} from "react";
import {useAuth} from "../hooks/useAuth";
import {useLiveSession} from "../hooks/useLiveSession";
import {useReload} from "../hooks/useReload";
import AuthPage from "../auth/AuthPage";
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

    // The loaders have run for someone else, or for nobody: this user logged in after that
    const loaded = useMatch({ from: "/app", shouldThrow: false })?.loaderData;
    const outdated = loaded !== undefined && (loaded?.token ?? null) !== auth.token;
    const { reloadAll } = useReload();
    useEffect(() => {
        if (auth.token !== null && outdated) void reloadAll();
    }, [auth.token, outdated, reloadAll]);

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
    if (!live.hasConnected) return <ConnectingScreen onCancel={ auth.logout }/>;
    return <SignedIn token={ auth.token } username={ auth.username } live={ live }
                     data={ outdated ? null : loaded ?? null } onLogout={ auth.logout }
                     onRenamed={ auth.rename } onForget={ auth.forget }/>;
}
