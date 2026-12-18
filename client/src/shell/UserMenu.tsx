import { ArrowRightStartOnRectangleIcon, Cog6ToothIcon } from "@heroicons/react/24/outline";
import { Link } from "@tanstack/react-router";
import UserAvatar from "../ui/UserAvatar";

interface Props {
    username: string;
    onDisconnect: () => void;
}

export default function UserMenu({ username, onDisconnect }: Props) {
    return (
        <div className="flex items-center gap-x-2 px-3 py-2 text-sm/6 font-semibold text-gray-900 dark:text-white">
            <Link
                to="/settings"
                title="Inställningar"
                className="group flex min-w-0 flex-1 items-center gap-x-4 rounded-md px-3 py-1 hover:bg-gray-50 dark:hover:bg-white/5"
            >
                <UserAvatar name={username} />
                <span className="truncate">{username}</span>
                <Cog6ToothIcon
                    aria-hidden="true"
                    className="ml-auto size-6 shrink-0 text-gray-400 group-hover:text-indigo-600 dark:group-hover:text-white"
                />
                <span className="sr-only">Inställningar</span>
            </Link>
            <button
                onClick={onDisconnect}
                title="Koppla från"
                className="shrink-0 rounded-md p-1 text-gray-400 hover:bg-gray-50 hover:text-indigo-600 dark:hover:bg-white/5 dark:hover:text-white"
            >
                <ArrowRightStartOnRectangleIcon aria-hidden="true" className="size-6" />
                <span className="sr-only">Koppla från</span>
            </button>
        </div>
    );
}