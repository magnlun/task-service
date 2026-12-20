import type { ReactElement, ReactNode } from "react";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";

/** Mount once near the app root: it shares the open delay, so moving between tooltips feels instant. */
export const TooltipProvider = BaseTooltip.Provider;

interface Props {
    /** The tooltip text. Falsy means no tooltip, so it can be conditional. */
    label: ReactNode;
    /** The element to attach to. It must be a single element that accepts a ref, e.g. a <button>. */
    children: ReactElement;
    side?: "top" | "right" | "bottom" | "left";
    align?: "start" | "center" | "end";
    /** Milliseconds before it opens on hover. Base UI's default is 600. */
    delay?: number;
    disabled?: boolean;
}

/** A small hover/focus hint. A visual extra only: the trigger still needs its own aria-label. */
export default function Tooltip({ label, children, side = "top", align = "center", delay, disabled }: Props) {
    if (!label) return children;
    delay = delay || 200;
    return (
        <BaseTooltip.Root disabled={ disabled }>
            <BaseTooltip.Trigger render={ children } delay={ delay }/>
            <BaseTooltip.Portal>
                <BaseTooltip.Positioner side={ side } align={ align } sideOffset={ 6 } className="z-50">
                    <BaseTooltip.Popup
                        className="max-w-xs origin-[var(--transform-origin)] rounded-md bg-gray-900 px-2 py-1 text-xs font-medium text-white shadow-lg transition-[transform,opacity] duration-100 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-instant:transition-none data-starting-style:scale-95 data-starting-style:opacity-0 dark:bg-gray-700"
                    >
                        { label }
                    </BaseTooltip.Popup>
                </BaseTooltip.Positioner>
            </BaseTooltip.Portal>
        </BaseTooltip.Root>
    );
}