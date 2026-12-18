import { EyeIcon, EyeSlashIcon } from "@heroicons/react/24/outline";
import { useState, type InputHTMLAttributes, type KeyboardEvent } from "react";
import TextInput from "./TextInput";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

const SHORTCUT = "Alt+F8";

/**
 * A password field with an eye button that shows or hides what is typed. The button is not in the tab order
 * (Tab goes on to the next field), so Alt+F8 in the field does the same for keyboard users.
 * `className` goes on the wrapper (so `w-full` works as for TextInput). Other props go to the input.
 */
export default function PasswordInput({ className = "", onKeyDown, ...props }: Props) {
    const [visible, setVisible] = useState(false);
    const label = `${visible ? "Dölj lösenordet" : "Visa lösenordet"} (${SHORTCUT})`;

    function keyDown(event: KeyboardEvent<HTMLInputElement>) {
        if (event.altKey && event.key === "F8") {
            event.preventDefault();
            setVisible((v) => !v);
        }
        onKeyDown?.(event);
    }

    return (
        <div className={`relative ${className}`}>
            <TextInput
                {...props}
                type={visible ? "text" : "password"}
                onKeyDown={keyDown}
                aria-keyshortcuts={SHORTCUT}
                className="w-full pr-10"
            />
            <button
                type="button"
                onClick={() => setVisible((v) => !v)}
                onMouseDown={(e) => e.preventDefault()} // clicking it does not take the focus (and the caret) from the field
                tabIndex={-1} // Tab goes from the password to the next field, not to this button
                aria-label={label}
                aria-pressed={visible}
                title={label}
                className="absolute inset-y-0 right-0 flex items-center rounded-md px-3 text-gray-400 hover:text-gray-600 dark:hover:text-white"
            >
                {visible ? <EyeSlashIcon aria-hidden="true" className="size-5" /> : <EyeIcon aria-hidden="true" className="size-5" />}
            </button>
        </div>
    );
}