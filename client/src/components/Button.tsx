import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "danger";

const styles: Record<Variant, string> = {
  primary: "bg-indigo-600 text-white hover:bg-indigo-500",
  secondary:
    "bg-white text-gray-900 outline-1 -outline-offset-1 outline-gray-300 hover:bg-gray-50 dark:bg-white/5 dark:text-white dark:outline-white/10 dark:hover:bg-white/10",
  danger:
    "bg-white text-red-600 outline-1 -outline-offset-1 outline-red-300 hover:bg-red-50 dark:bg-white/5 dark:text-red-400 dark:outline-red-400/30 dark:hover:bg-red-500/10",
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export default function Button({ variant = "secondary", className = "", ...props }: Props) {
  return (
    <button
      className={`rounded-md px-3 py-1.5 text-sm/6 font-semibold disabled:opacity-50 ${styles[variant]} ${className}`}
      {...props}
    />
  );
}
