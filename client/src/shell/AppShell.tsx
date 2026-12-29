import { Bars3Icon, XMarkIcon } from "@heroicons/react/24/outline";
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { classNames } from "../classNames";
import { useIsDesktop } from "../hooks/useIsDesktop";

/**
 * The base layout. On wide screens the sidebar is fixed on the left. On small screens it is a drawer
 * that slides in over the page from a top bar, and closes when a group is picked. At / there is no page
 * to go back to, so there the drawer is always open and cannot be closed.
 */
export default function AppShell({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
    const desktop = useIsDesktop();
    const path = useRouterState({ select: (state) => state.location.pathname });
    // The drawer is open for the page it was opened on: going somewhere else closes it
    const [openOn, setOpenOn] = useState<string | null>(null);
    const pinned = path === "/";
    const open = pinned || openOn === path;
    const close = () => setOpenOn(null);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenOn(null);
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open]);

    return (
        <div className="min-h-screen bg-white text-gray-900 dark:bg-gray-900 dark:text-white">
            <div className="sticky top-0 z-30 flex h-14 items-center gap-x-3 border-b border-gray-200 bg-white px-4 lg:hidden dark:border-white/10 dark:bg-gray-900">
                <button
                    type="button"
                    onClick={() => setOpenOn(path)}
                    aria-expanded={open}
                    className="-m-2 rounded-md p-2 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
                >
                    <span className="sr-only">Öppna menyn</span>
                    <Bars3Icon aria-hidden="true" className="size-6" />
                </button>
                <img alt="" src="/icon-192.png" className="size-7 rounded-lg" />
                <span className="text-sm/6 font-semibold">Uppgifter</span>
            </div>

            {open && <div className="fixed inset-0 z-40 bg-gray-900/50 lg:hidden" onClick={close} aria-hidden="true" />}
            <aside
                inert={!desktop && !open}
                className={classNames(
                    "fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col transition-transform duration-300 ease-in-out lg:max-w-none lg:translate-x-0",
                    open ? "translate-x-0" : "-translate-x-full",
                )}
            >
                {sidebar}
                {!pinned && (
                    <button
                        type="button"
                        onClick={close}
                        className="absolute top-4 right-4 rounded-md p-1 text-gray-400 hover:text-gray-600 lg:hidden dark:hover:text-white"
                    >
                        <span className="sr-only">Stäng menyn</span>
                        <XMarkIcon aria-hidden="true" className="size-6" />
                    </button>
                )}
            </aside>

            <main className="transition-[padding] duration-300 lg:pl-72 lg:has-[[data-detail-open=true]]:pr-96">
                <div className="space-y-8 px-4 py-6 sm:px-6 lg:px-8 lg:py-10">{children}</div>
            </main>
        </div>
    );
}