import { ArrowPathIcon } from "@heroicons/react/24/outline";
import { useEffect, useRef, useState } from "react";
import { classNames } from "../classNames";

/** How far the arrow has to be pulled, and how far it can go, in pixels. It moves half as far as the finger. */
const THRESHOLD = 64;
const MAX = 96;

/** Whether a pull that starts here has nothing left to scroll up: neither the page nor a panel on top of it */
function atTop(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    if (target.closest("[role=dialog], [role=listbox], [role=menu]")) return false;
    if (target.closest("input, textarea, select") === document.activeElement) return false; // moving the cursor
    for (let el: Element | null = target; el && el !== document.body; el = el.parentElement) {
        if (el.scrollTop > 0) return false;
        if (getComputedStyle(el).position === "fixed") return true; // the page behind it does not matter
    }
    return window.scrollY <= 0;
}

/**
 * Pull down on a touch screen to load the data again. It replaces the browser's own gesture, which restarts the whole
 * app (index.css turns that off). Only the arrow moves, never the page, so there is nothing that has to bounce back.
 */
export default function PullToRefresh({ onRefresh }: { onRefresh: () => Promise<void> }) {
    const [distance, setDistance] = useState(0);
    const [refreshing, setRefreshing] = useState(false);
    const busy = useRef(false);

    useEffect(() => {
        let start: { x: number; y: number } | null = null; // null: this touch is not a pull
        let pulling = false;
        let pulled = 0;

        function reset() {
            start = null;
            pulling = false;
            pulled = 0;
            setDistance(0);
        }

        function onStart(e: TouchEvent) {
            if (start) reset(); // a second finger
            if (busy.current || e.touches.length !== 1 || !atTop(e.target)) return;
            start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }

        function onMove(e: TouchEvent) {
            if (!start) return;
            const dx = e.touches[0].clientX - start.x;
            const dy = e.touches[0].clientY - start.y;
            if (!pulling) {
                if (dx === 0 && dy === 0) return;
                // The first movement decides. Not cancelable: the browser is already scrolling.
                if (dy <= Math.abs(dx) || !e.cancelable) {
                    start = null;
                    return;
                }
                pulling = true;
            }
            if (e.cancelable) e.preventDefault(); // or the page is dragged along
            pulled = Math.min(MAX, Math.max(0, dy / 2));
            setDistance(pulled);
        }

        async function onEnd() {
            const refresh = pulling && pulled >= THRESHOLD;
            if (start) reset();
            if (!refresh) return;
            busy.current = true;
            setRefreshing(true);
            try {
                await onRefresh();
            } finally {
                busy.current = false;
                setRefreshing(false);
            }
        }

        const end = () => void onEnd();
        document.addEventListener("touchstart", onStart, { passive: true });
        document.addEventListener("touchmove", onMove, { passive: false }); // calls preventDefault
        document.addEventListener("touchend", end);
        document.addEventListener("touchcancel", reset);
        return () => {
            document.removeEventListener("touchstart", onStart);
            document.removeEventListener("touchmove", onMove);
            document.removeEventListener("touchend", end);
            document.removeEventListener("touchcancel", reset);
        };
    }, [onRefresh]);

    const shown = refreshing ? THRESHOLD : distance;
    return (
        <div role="status" className="pointer-events-none fixed inset-x-0 top-0 z-70 flex justify-center">
            <div
                style={{ transform: `translateY(${shown - 48}px)`, opacity: Math.min(1, shown / THRESHOLD) }}
                className={classNames(
                    "grid size-10 place-items-center rounded-full bg-white text-indigo-600 shadow-lg ring-1 ring-black/5 dark:bg-gray-800 dark:text-indigo-400 dark:ring-white/10",
                    distance === 0 ? "transition duration-200" : "", // follows the finger directly
                )}
            >
                <ArrowPathIcon
                    aria-hidden="true"
                    style={refreshing ? undefined : { transform: `rotate(${distance * 3}deg)` }}
                    className={classNames("size-5", refreshing ? "animate-spin" : "")}
                />
            </div>
            {refreshing && <span className="sr-only">Uppdaterar…</span>}
        </div>
    );
}
