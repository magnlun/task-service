import {Link, useNavigate, useParams} from "@tanstack/react-router";
import {useEffect} from "react";
import {useReload} from "../hooks/useReload";
import {useSession} from "../session-context";
import GroupView from "../groups/GroupView";
import Muted from "../ui/Muted";

/** The page at /groups/:groupId */
export default function GroupPage() {
    const { groupId } = useParams({ from: "/app/groups/$groupId" });
    const { token, groups, groupsLoaded, renameGroup, live, settings, updateSettings } = useSession();
    const navigate = useNavigate();
    const { reloadApp } = useReload();
    const group = groups.find((g) => g.id === groupId);

    // Subscribe to the group while it is open. The members and tasks are loaded again once the server confirms it.
    const openId = group?.id ?? null;
    const { openGroup } = live;
    useEffect(() => {
        openGroup(openId);
        return () => openGroup(null);
    }, [openId, openGroup]);

    if (!group) {
        if (!groupsLoaded) return <Muted>Laddar…</Muted>;
        return (
            <Muted>
                Gruppen finns inte, eller så har du inte tillgång till den.{ " " }
                <Link to="/" className="font-semibold text-indigo-600 dark:text-indigo-400">
                    Till startsidan
                </Link>
            </Muted>
        );
    }

    return (
        <GroupView
            key={ group.id }
            token={ token }
            group={ group }
            settings={ settings }
            onChooseView={(view) => void updateSettings({ defaultView: view })}
            onGone={ (gone) => {
                live.forgetGroup(gone.id);
                void reloadApp();
                void navigate({ to: "/" });
            } }
            onShowDone={(show) => void updateSettings({ showDone: show })}
            onRename={ (name) => renameGroup(group.id, name) }
        />
    );
}
