import { Listbox, ListboxButton, ListboxOption, ListboxOptions } from "@headlessui/react";
import { UserIcon } from "@heroicons/react/24/outline";
import { CheckIcon } from "@heroicons/react/24/solid";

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
export default function SubtaskAssignee({ value, members, label, onChange }: Props) {
    // Keep the current one in the list even if they have just left, so the list never shows the wrong person
    const names = new Set(members ?? []);
    if (value) names.add(value);

    return (
        <Listbox value={ value ?? NOBODY } onChange={ (name: string) => onChange(name || null) }
                 disabled={ members === null }>
            <ListboxButton
                aria-label={ `Ansvarig för ${ label }: ${ value ?? "ingen" }` }
                title={ value ? `Ansvarig: ${ value }` : "Välj ansvarig" }
                className="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium text-gray-400 outline-1 -outline-offset-1 outline-gray-300 hover:text-gray-600 focus-visible:outline-2 focus-visible:outline-indigo-600 data-disabled:opacity-50 dark:outline-white/10 dark:hover:text-white data-[assigned]:bg-indigo-50 data-[assigned]:text-indigo-700 data-[assigned]:outline-indigo-200 dark:data-[assigned]:bg-indigo-500/20 dark:data-[assigned]:text-indigo-300 dark:data-[assigned]:outline-indigo-400/30"
                data-assigned={ value ? "" : undefined }
            >
                { value ? value.charAt(0).toUpperCase() : <UserIcon aria-hidden="true" className="size-4"/> }
            </ListboxButton>
            <ListboxOptions
                anchor="bottom end"
                transition
                className="z-50 mt-1 max-h-60 w-48 overflow-auto rounded-md bg-white py-1 text-sm shadow-lg outline-1 outline-black/5 [--anchor-gap:4px] data-leave:transition data-leave:duration-100 data-leave:ease-in data-closed:data-leave:opacity-0 dark:bg-gray-800 dark:shadow-none dark:-outline-offset-1 dark:outline-white/10"
            >
                { [NOBODY, ...[...names].sort()].map((name) => (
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
