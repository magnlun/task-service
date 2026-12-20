import {Popover, PopoverButton, PopoverPanel} from "@headlessui/react";
import RoundButton from "../ui/CircleButton";
import {UserPlusIcon} from "@heroicons/react/24/outline";
import TextInput from "../ui/TextInput";
import {useState, type SubmitEvent} from "react";
import {api} from "../api";

interface Props {
    addPerson: (username: string) => void;
    groupId: string;
    token: string;
}

type AddMemberResponse = { username: string; alreadyMember: boolean };

// Map backend messages to Swedish UI text; fall back to a generic message.
const ERROR_MESSAGES: Record<string, string> = {
    "No such user.": "Användaren finns inte.",
};

function extractError(err: unknown): string {
    const detail =
        (err as { detail?: string })?.detail ??
        (err as { body?: { detail?: string } })?.body?.detail ??
        (err as { data?: { detail?: string } })?.data?.detail;
    if (detail) return ERROR_MESSAGES[detail] ?? detail;
    return "Något gick fel. Försök igen.";
}

export const AddPersonButton = ({addPerson, groupId, token}: Props) => {
    const [error, setError] = useState<string | null>(null);
    const [info, setInfo] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    async function submit(event: SubmitEvent<HTMLFormElement>, close: () => void) {
        event.preventDefault();
        if (submitting) return;

        const form = event.currentTarget;
        const username = String(new FormData(form).get("username") ?? "").trim();
        if (!username) return;

        setSubmitting(true);
        setError(null);
        setInfo(null);

        try {
            const res = await api<AddMemberResponse>(`/api/groups/${groupId}/members/`, {
                token,
                method: "POST",
                body: {username},
            });

            if (res.alreadyMember) {
                setInfo(`${res.username} är redan medlem.`);
                return;
            }

            addPerson(res.username); // use the canonical username from the server
            form.reset();
            close();
        } catch (err) {
            setError(extractError(err));
        } finally {
            setSubmitting(false);
        }
    }

    function resetMessages() {
        setError(null);
        setInfo(null);
    }

    return (
        <Popover className="relative">
            <RoundButton
                as={PopoverButton}
                tooltip="Lägg till person"
                aria-label="Lägg till person"
                onClick={resetMessages}
            >
                <UserPlusIcon aria-hidden="true" className="size-4"/>
            </RoundButton>
            <PopoverPanel
                anchor="bottom end"
                transition
                className="z-50 w-64 rounded-md bg-white p-3 text-sm shadow-lg outline-1 outline-black/5 [--anchor-gap:4px] data-leave:transition data-leave:duration-100 data-leave:ease-in data-closed:data-leave:opacity-0 dark:bg-gray-800 dark:shadow-none dark:-outline-offset-1 dark:outline-white/10"
            >
                {({close}) => (
                    <form onSubmit={(e) => submit(e, close)} className="flex flex-col gap-2" noValidate>
                        <TextInput
                            name="username"
                            placeholder="Användarnamn"
                            autoComplete="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            autoFocus
                            required
                            disabled={submitting}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? "add-person-error" : undefined}
                            onChange={error || info ? resetMessages : undefined}
                            className="w-full"
                        />
                        {error && (
                            <p id="add-person-error" role="alert" className="text-xs text-red-600 dark:text-red-400">
                                {error}
                            </p>
                        )}
                        {info && (
                            <p role="status" className="text-xs text-gray-600 dark:text-gray-300">
                                {info}
                            </p>
                        )}
                        <button
                            type="submit"
                            disabled={submitting}
                            className="rounded-md bg-gray-900 px-3 py-1.5 text-white disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900"
                        >
                            {submitting ? "Lägger till…" : "Lägg till"}
                        </button>
                    </form>
                )}
            </PopoverPanel>
        </Popover>
    );
};