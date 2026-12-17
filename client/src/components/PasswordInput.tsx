import { EyeIcon, EyeSlashIcon } from "@heroicons/react/24/outline";
import { useState, type InputHTMLAttributes } from "react";
import TextInput from "./TextInput";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

/**
 * A password field with an eye button that shows or hides what is typed.
 * `className` goes on the wrapper (so `w-full` works as for TextInput). Other props go to the input.
 */
export default function PasswordInput({ className = "", ...props }: Props) {
    const [visible, setVisible] = useState(false);
    const label = visible ? "Dölj lösenordet" : "Visa lösenordet";

    return (
        <div className={`relative ${className}`}>
            <TextInput {...props} type={visible ? "text" : "password"} className="w-full pr-10" />
            <button
                type="button"
                onClick={() => setVisible((v) => !v)}
                onMouseDown={(e) => e.preventDefault()} // clicking it does not take the focus (and the caret) from the field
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