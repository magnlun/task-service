import type {ReactNode} from "react";

/** The group's name, with room for actions on the right */
export default function GroupHeader({ name, children }: { name: string; children?: ReactNode }) {
    return (
        <div className="flex items-start justify-between gap-x-4">
            <h1 className="text-2xl/9 font-bold tracking-tight">{ name }</h1>
            <div className="flex items-center gap-x-2">
                { children }
            </div>
        </div>
    );
}
