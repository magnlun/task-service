import type { InputHTMLAttributes } from "react";

export default function TextInput({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`block rounded-md bg-white px-3 py-1.5 text-sm/6 pointer-coarse:text-base/6 text-gray-900 outline-1 -outline-offset-1 outline-gray-300 focus:outline-2 focus:-outline-offset-2 focus:outline-indigo-600 dark:bg-white/5 dark:text-white dark:outline-white/10 dark:focus:outline-indigo-500 ${className}`}
      {...props}
      enterKeyHint="done"
    />
  );
}
