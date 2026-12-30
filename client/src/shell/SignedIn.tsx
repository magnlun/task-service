import {Outlet, useNavigate, useParams, useRouterState} from "@tanstack/react-router";
import {useGroups} from "../hooks/useGroups";
import type {useLiveSession} from "../hooks/useLiveSession";
import {useLiveEvents} from "../hooks/useLiveEvents";
import {useReload} from "../hooks/useReload";
import {useSecondsLeft} from "../hooks/useSecondsLeft";
import type {AppData} from "../loaders";
import {SessionContext} from "../session-context";
import Muted from "../ui/Muted";
import AppShell from "./AppShell";
import ConnectionBanner from "./ConnectionBanner";
import AdminTools from "./AdminTools";
import SessionWarning from "./SessionWarning";
import Sidebar from "./Sidebar";
import PullToRefresh from "./PullToRefresh";
import PushPrompt from "./PushPrompt";
import {usePush} from "../hooks/usePush";
import {askPermission} from "../notify";
import {unsubscribe} from "../push";
import {useSettings} from "../hooks/useSettings";
import {useEffect, useState} from "react";

interface Props {
    token: string;
    username: string;
    live: ReturnType<typeof useLiveSession>;
    /** The groups and settings from the route loader. null until they are loaded. */
    data: AppData | null;
    onLogout: () => void;
    onRenamed: (username: string) => void;
    /** Forget the session here only: the server has already ended it */
    onForget: () => void;
}

/** /groups/:groupId/tasks/:taskId is the same page as /groups/:groupId */
const pageOf = (path: string | undefined) => path?.split("/").slice(1, 3).join("/");

/** The layout when logged in: the group list on the left and the current page (the Outlet) in the middle */
export default function SignedIn({ token, username, live, data, onLogout, onRenamed, onForget }: Props) {
    const { groups, loaded, error, create, rename, apply } = useGroups(token, data?.groups);
    useLiveEvents(live.listen, apply);
    const secondsLeft = useSecondsLeft(live.deadline);
    const selectedId = useParams({ strict: false }).groupId ?? null;
    const navigate = useNavigate();
    const { settings, error: settingsError, update: updateSettings } = useSettings(token, data?.settings);
    const { reloadAll } = useReload();
    // The router keeps the old page until the new one is loaded. Say that something is happening instead.
    const opening = useRouterState({
        select: ({ status, location, resolvedLocation }) =>
            status === "pending" && pageOf(location.pathname) !== pageOf(resolvedLocation?.pathname),
    });

    const device = usePush(token);
    const push = {
        ...device,
        async enable() {
            const on = await device.enable();
            if (on) turnBellsOn();
            return on;
        },
    };

    /** The bell of a group. Turning it on is a click, which is what asking for the permission needs. */
    function toggleNotify(groupId: string) {
        const on = !live.notifyIds.includes(groupId);
        if (on && push.status === "off" && !push.declined) void device.enable(); // only this bell
        else if (on && push.status === "unavailable") void askPermission();
        live.setGroupNotify(groupId, on);
    }

    /** Someone who said yes to notifications but has no bell on would get none, so turn them on for every group */
    function turnBellsOn() {
        if (live.notifyIds.length > 0) return;
        for (const group of groups) live.setGroupNotify(group.id, true);
        void updateSettings({ notifyByDefault: true });
    }

    function logout() {
        onLogout();
        void navigate({ to: "/" }); // the next user should not land in this user's group
    }

    function accountDeleted() {
        onForget();
        void unsubscribe().catch(() => {}); // the server has forgotten this device with the account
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
            value={ { token, groups, groupsLoaded: loaded, renameGroup: rename, live, push, settings, settingsError, updateSettings, onRenamed, onAccountDeleted: accountDeleted } }>
            <PullToRefresh onRefresh={ reloadAll }/>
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
                        onToggleNotify={ toggleNotify }
                        onDisconnect={ logout }
                    />
                }
            >
                { showBanner && <ConnectionBanner/> }
                { loaded && settings && <PushPrompt push={ push }/> }
                <SessionWarning secondsLeft={ secondsLeft }/>
                { opening ? <Muted>Laddar…</Muted> : <Outlet/> }
                { live.isAdmin && (
                    <AdminTools connected={ live.connected } secondsLeft={ secondsLeft } log={ live.log }
                                onPing={ live.ping } onLog={ live.addLog }/>
                ) }
            </AppShell>
        </SessionContext>
    );
}
