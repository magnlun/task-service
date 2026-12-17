import type { ComponentType } from "react";
import { google } from "./google";
import { microsoft } from "./microsoft";

/** A way to sign in with another service. To add one: write it like microsoft.tsx or google.tsx and list it below. */
export interface Provider {
    /** The same id as on the server, in /api/login/<id>/ */
    id: string;
    label: string;
    /** False when it is not set up (no client id): it is then not shown anywhere */
    enabled: boolean;
    /** Opens the provider's sign-in and resolves to what the server needs to check, or null if the user gave up */
    credential: () => Promise<string | null>;
    Icon: ComponentType<{ className?: string }>;
}

export const providers: Provider[] = [microsoft, google].filter((provider) => provider.enabled);

export const providerLabel = (id: string) => providers.find((p) => p.id === id)?.label ?? id;
