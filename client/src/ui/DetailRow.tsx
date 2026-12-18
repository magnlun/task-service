import type { ReactNode } from "react";

/** One label and value in a definition list */
export default function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}
