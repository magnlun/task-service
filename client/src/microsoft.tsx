import { BrowserAuthErrorCodes, BrowserCacheLocation, PublicClientApplication, type AuthError } from "@azure/msal-browser";
import type { Provider } from "./providers";

/** The Application (client) ID of the app registration in Microsoft Entra. No id = no Microsoft button. */
const clientId = import.meta.env.VITE_MICROSOFT_CLIENT_ID;

/**
 * How long the user has to sign in, from when the popup opens. MSAL's minute is too short for waiting for a code by email.
 * MSAL does not notice that the popup is closed, so nothing may be locked while it waits (see Provider.restartable).
 */
const POPUP_TIMEOUT_MS = 5 * 60_000;

/** What MSAL says when nothing came of the popup: closed, left alone for too long, or replaced by a new one */
const GAVE_UP: string[] = [
    BrowserAuthErrorCodes.userCancelled,
    BrowserAuthErrorCodes.timedOut,
    BrowserAuthErrorCodes.interactionInProgressCancelled,
];

let app: Promise<PublicClientApplication> | null = null;
function getApp() {
    app ??= (async () => {
        const pca = new PublicClientApplication({
            auth: {
                clientId: clientId!,
                authority: "https://login.microsoftonline.com/common", // work, school and personal accounts
                redirectUri: `${window.location.origin}/blank.html`, // the popup lands on an empty page, which MSAL reads
            },
            cache: { cacheLocation: BrowserCacheLocation.MemoryStorage }, // we only need the ID token once, so keep nothing
            system: { popupBridgeTimeout: POPUP_TIMEOUT_MS },
        });
        await pca.initialize();
        return pca;
    })();
    return app;
}

/** Opens the Microsoft sign-in popup, instead of one that is already waiting. Resolves to the ID token, or null if the user gave up. */
async function idToken(): Promise<string | null> {
    const pca = await getApp();
    try {
        const result = await pca.loginPopup({
            scopes: ["openid", "profile", "email"],
            prompt: "select_account",
            overrideInteractionInProgress: true,
        });
        return result.idToken;
    } catch (err) {
        if (GAVE_UP.includes((err as AuthError).errorCode)) return null;
        throw err;
    }
}

function Icon({ className }: { className?: string }) {
    return (
        <svg aria-hidden="true" viewBox="0 0 21 21" className={className}>
            <rect x="1" y="1" width="9" height="9" fill="#f25022" />
            <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
            <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
            <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
        </svg>
    );
}

export const microsoft: Provider = { id: "microsoft", label: "Microsoft", enabled: Boolean(clientId), credential: idToken, restartable: true, Icon };