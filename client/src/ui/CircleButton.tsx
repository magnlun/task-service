// ui/RoundButton.tsx
import type { ComponentPropsWithoutRef, ElementType, ReactNode } from "react";
import Tooltip from "../ui/Tooltip";

const BASE =
    "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium outline-1 -outline-offset-1 outline-gray-300 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-50 data-disabled:opacity-50 dark:outline-white/10";

const TONES = {
    default:
        "text-gray-400 hover:text-gray-600 dark:hover:text-white data-filled:bg-indigo-50 data-filled:text-indigo-700 data-filled:outline-indigo-200 dark:data-filled:bg-indigo-500/20 dark:data-filled:text-indigo-300 dark:data-filled:outline-indigo-400/30",
    danger: "text-red-400 hover:text-red-600 dark:hover:text-red-300",
} as const;

type Props<T extends ElementType> = {
    /** What to render: a plain button by default, or e.g. ListboxButton / PopoverButton */
    as?: T;
    /** Hover/focus hint. Visual only, so the aria-label below is required. */
    tooltip?: ReactNode;
    "aria-label": string;
    /** Highlights the button, e.g. when the picker has a value */
    filled?: boolean;
    tone?: keyof typeof TONES;
    children: ReactNode;
} & Omit<ComponentPropsWithoutRef<T>, "as" | "className" | "children">;

/** A small round icon/initial button, with an optional tooltip. */
export default function RoundButton<T extends ElementType = "button">(
    { as, tooltip, filled, tone = "default", children, ...rest }: Props<T>,
) {
    const Component: ElementType = as ?? "button";

    return (
        <Tooltip label={ tooltip }>
            <Component
                { ...(Component === "button" ? { type: "button" } : {}) }
                { ...rest }
                className={ `${ BASE } ${ TONES[tone] }` }
                data-filled={ filled ? "" : undefined }
            >
                { children }
            </Component>
        </Tooltip>
    );
}