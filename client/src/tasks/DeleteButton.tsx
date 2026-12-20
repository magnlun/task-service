
import {TrashIcon} from "@heroicons/react/24/outline";
import RoundButton from "../ui/CircleButton";

interface Props {
    onClick: () => void;
    disabled?: boolean;
}

/** When a task is due: a small round button with the day of month, and a calendar popover. */
export default function DeleteButton({ disabled, onClick }: Props) {

    return <RoundButton tone="danger" tooltip="Ta bort uppgift" aria-label={ `Ta bort uppgift` }
                        disabled={ disabled } onClick={ onClick }>
        <TrashIcon aria-hidden="true" className="size-4"/>
    </RoundButton>;
}
