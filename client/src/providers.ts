import type { ComponentType } from "react";
import { google } from "./google";
import { microsoft } from "./microsoft";

/** What a sign-in with the service is for: to log in here, or to link the service to the account in use */
export type Purpose = "login" | "link";

/** A way to sign in with another service. To add one: write it like microsoft.tsx or google.tsx and list it below. */
export interface Provider {
    /** The same id as on the server, in /api/login/<id>/ */
    id: string;
    label: string;
    /** False when it is not set up (no client id): it is then not shown anywhere */
    enabled: boolean;
    /** Opens the provider's sign-in and resolves to what the server needs to check, or null if the user gave up */
    credential: (purpose: Purpose) => Promise<string | null>;
    /**
     * credential() may be called again while it waits, and the first call then resolves to null. For a service that does
     * not say when the user closes the popup: the buttons stay on meanwhile, so the user can try again.
     */
    restartable?: boolean;
    /**
     * For a service that is opened in this window instead of a popup: the app then starts over when the user is back.
     * Gives what credential() would have, once, or null if the app was not started that way (for this purpose).
     */
    returned?: (purpose: Purpose) => Promise<string | null> | null;
    Icon: ComponentType<{ className?: string }>;
}

export const providers: Provider[] = [microsoft, google].filter((provider) => provider.enabled);

export const providerLabel = (id: string) => providers.find((p) => p.id === id)?.label ?? id;
