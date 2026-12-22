import type {ReactNode} from "react";
import GroupName from "./GroupName";

interface Props {
    name: string;
    /** Saves a new name. Resolves to true if it was saved. */
    onRename: (name: string) => Promise<boolean>;
    children?: ReactNode;
}

/** The group's name (click to rename), with room for actions on the right */
export default function GroupHeader({ name, onRename, children }: Props) {
    return (
        <div className="flex items-start justify-between gap-x-4">
            <GroupName name={ name } onRename={ onRename }/>
            <div className="flex shrink-0 items-center gap-x-2">
                { children }
            </div>
        </div>
    );
}
