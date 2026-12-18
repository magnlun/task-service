import type { ReactNode } from "react";

export default function Muted({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`text-sm/6 text-gray-500 dark:text-gray-400 ${className}`}>{children}</p>;
}
