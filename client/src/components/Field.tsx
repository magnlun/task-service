import type { ReactNode } from "react";

export default function Field({ label, children }: { label: string; children: ReactNode }) {
    return (
        <label className="block">
            <span className="mb-1 block text-sm/6 font-medium">{label}</span>
            {children}
        </label>
    );
}