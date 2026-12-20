import { Listbox, ListboxButton, ListboxOption, ListboxOptions } from "@headlessui/react";
import { UserIcon } from "@heroicons/react/24/outline";
import { CheckIcon } from "@heroicons/react/24/solid";
import { assignableNames } from "../hooks/useMembers";
import Tooltip from "../ui/Tooltip";
import RoundButton from "./CircleButton";

interface Props {
    /** A username, or null for nobody */
    value: string | null;
    /** The usernames of the group, or null while they load */
    members: string[] | null;
    /** Names the picker for screen readers, e.g. the subtask's title */
    label: string;
    onChange: (username: string | null) => void;
}

const NOBODY = "";

/** Who does a subtask: a small round button with their initial, and a list of the members. */
export default function AssigneeButton({ value, members, label, onChange }: Props) {
    let title = value ? `Ansvarig: ${ value }` : "Välj ansvarig";
    return (
        <Listbox value={ value ?? NOBODY } onChange={ (name: string) => onChange(name || null) }
                 disabled={ members === null }>
            <RoundButton as={ ListboxButton } tooltip={ title } filled={ !!value }
                         aria-label={ `Ansvarig för ${ label }: ${ value ?? "ingen" }` }>
                { value ? value.charAt(0).toUpperCase() : <UserIcon aria-hidden="true" className="size-4"/> }
            </RoundButton>
            <ListboxOptions
                anchor="bottom end"
                transition
                className="z-50 mt-1 max-h-60 w-48 overflow-auto rounded-md bg-white py-1 text-sm shadow-lg outline-1 outline-black/5 [--anchor-gap:4px] data-leave:transition data-leave:duration-100 data-leave:ease-in data-closed:data-leave:opacity-0 dark:bg-gray-800 dark:shadow-none dark:-outline-offset-1 dark:outline-white/10"
            >
                { [NOBODY, ...assignableNames(members, value)].map((name) => (
                    <ListboxOption
                        key={ name }
                        value={ name }
                        className="group relative cursor-default py-2 pr-9 pl-3 text-gray-900 select-none data-focus:bg-indigo-600 data-focus:text-white data-focus:outline-hidden dark:text-white dark:data-focus:bg-indigo-500"
                    >
                        <span className="block truncate group-data-selected:font-semibold">{ name || "Ingen ansvarig" }</span>
                        <span
                            className="absolute inset-y-0 right-0 flex items-center pr-3 text-indigo-600 group-not-data-selected:hidden group-data-focus:text-white dark:text-indigo-400">
                            <CheckIcon aria-hidden="true" className="size-4"/>
                        </span>
                    </ListboxOption>
                )) }
            </ListboxOptions>
        </Listbox>
    );
}
