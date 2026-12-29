import {Outlet, useNavigate, useParams} from "@tanstack/react-router";
import {useGroups} from "../hooks/useGroups";
import type {useLiveSession} from "../hooks/useLiveSession";
import {useSecondsLeft} from "../hooks/useSecondsLeft";
import {SessionContext} from "../session-context";
import AppShell from "./AppShell";
import ConnectionBanner from "./ConnectionBanner";
import AdminTools from "./AdminTools";
import SessionWarning from "./SessionWarning";
import Sidebar from "./Sidebar";
import {useSettings} from "../hooks/useSettings";
import {useEffect, useState} from "react";

interface Props {
    token: string;
    username: string;
    live: ReturnType<typeof useLiveSession>;
    onLogout: () => void;
    onRenamed: (username: string) => void;
    /** Forget the session here only: the server has already ended it */
    onForget: () => void;
}

/** The layout when logged in: the group list on the left and the current page (the Outlet) in the middle */
export default function SignedIn({ token, username, live, onLogout, onRenamed, onForget }: Props) {
    const { groups, loaded, error, create, rename } = useGroups(token, live.groupsVersion);
    const secondsLeft = useSecondsLeft(live.deadline);
    const selectedId = useParams({ strict: false }).groupId ?? null;
    const navigate = useNavigate();
    const { settings, error: settingsError, update: updateSettings } = useSettings(token);

    function logout() {
        onLogout();
        void navigate({ to: "/" }); // the next user should not land in this user's group
    }

    function accountDeleted() {
        onForget();
        void navigate({ to: "/" });
    }

    const [showBanner, setShowBanner] = useState(false);
    useEffect(() => {
        if (live.connected) {
            setShowBanner(false);
            return;
        }
        const timer = setTimeout(() => setShowBanner(true), 2000);
        return () => clearTimeout(timer);
    }, [live.connected]);

    return (
        <SessionContext
            value={ { token, groups, groupsLoaded: loaded, renameGroup: rename, live, settings, settingsError, updateSettings, onRenamed, onAccountDeleted: accountDeleted } }>
            <AppShell
                sidebar={
                    <Sidebar
                        username={ username }
                        groups={ groups }
                        groupsLoaded={ loaded }
                        groupsError={ error }
                        onCreateGroup={ create }
                        notifying={ live.notifyIds }
                        selectedId={ selectedId }
                        onToggleNotify={ live.toggleNotify }
                        onDisconnect={ logout }
                    />
                }
            >
                { showBanner && <ConnectionBanner/> }
                <SessionWarning secondsLeft={ secondsLeft }/>
                <Outlet/>
                { live.isAdmin && (
                    <AdminTools connected={ live.connected } secondsLeft={ secondsLeft } log={ live.log }
                                onPing={ live.ping } onLog={ live.addLog }/>
                ) }
            </AppShell>
        </SessionContext>
    );
}
