import { BrowserAuthErrorCodes, BrowserCacheLocation, PublicClientApplication, type AuthError } from "@azure/msal-browser";
import type { Provider } from "./providers";

/** The Application (client) ID of the app registration in Microsoft Entra. No id = no Microsoft button. */
const clientId = import.meta.env.VITE_MICROSOFT_CLIENT_ID;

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
        });
        await pca.initialize();
        return pca;
    })();
    return app;
}

/** Opens the Microsoft sign-in popup. Resolves to the ID token, or null if the user closed the popup. */
async function idToken(): Promise<string | null> {
    const pca = await getApp();
    try {
        const result = await pca.loginPopup({ scopes: ["openid", "profile", "email"], prompt: "select_account" });
        return result.idToken;
    } catch (err) {
        if ((err as AuthError).errorCode === BrowserAuthErrorCodes.userCancelled) return null;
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

export const microsoft: Provider = { id: "microsoft", label: "Microsoft", enabled: Boolean(clientId), credential: idToken, Icon };