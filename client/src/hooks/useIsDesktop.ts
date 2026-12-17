import { useSyncExternalStore } from "react";

const query = window.matchMedia("(min-width: 1024px)"); // Tailwind's lg

/** True when the screen is wide enough for the sidebar to be always visible */
export function useIsDesktop(): boolean {
    return useSyncExternalStore(
        (onChange) => {
            query.addEventListener("change", onChange);
            return () => query.removeEventListener("change", onChange);
        },
        () => query.matches,
    );
}