import { providers } from "../providers";
import Button from "./Button";

/** "Sign in with <service>" for every service that is set up, with a line above. Nothing is shown if there are none. */
export default function ProviderButtons({ busy, onClick }: { busy: boolean; onClick: (providerId: string) => void }) {
    if (providers.length === 0) return null;
    return (
        <div className="mt-6 space-y-4">
            <p className="flex items-center gap-x-3 text-xs/5 text-gray-500 before:h-px before:flex-1 before:bg-gray-200 after:h-px after:flex-1 after:bg-gray-200 dark:text-gray-400 dark:before:bg-white/10 dark:after:bg-white/10">
                eller
            </p>
            {providers.map(({ id, label, Icon }) => (
                <Button key={id} type="button" onClick={() => onClick(id)} disabled={busy} className="flex w-full items-center justify-center gap-x-3">
                    <Icon className="size-5" />
                    Logga in med {label}
                </Button>
            ))}
        </div>
    );
}