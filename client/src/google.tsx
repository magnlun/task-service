import type { Provider, Purpose } from "./providers";
import { isInstalled } from "./push";

/** The OAuth client id of a "Web application" in Google Cloud. No id = no Google button. */
const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
/** How long to wait for the answer after the user is back in this window, before taking it that they gave up */
const GIVE_UP_AFTER_MS = 1500;

function random() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function openPopup(url: string) {
    const width = 500;
    const height = 650;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;
    return window.open(url, "google-sign-in", `popup,width=${width},height=${height},left=${left},top=${top}`);
}

/**
 * The answer from public/google-callback.html, which gets Google's redirect and passes on its #fragment.
 * It comes over a BroadcastChannel named after the state, as Google's pages may cut the popup off from this window
 * (so window.opener and popup.closed can not be trusted). Resolves to null if the user comes back here without one.
 */
function answer(state: string, popup: Window): Promise<URLSearchParams | null> {
    return new Promise((resolve) => {
        const channel = new BroadcastChannel(`google-sign-in:${state}`);
        let left = false;
        let timer: number | undefined;

        function finish(value: URLSearchParams | null) {
            channel.close();
            window.removeEventListener("blur", onBlur);
            window.removeEventListener("focus", onFocus);
            window.clearTimeout(timer);
            if (value === null) {
                try {
                    popup.close();
                } catch {
                    /* already gone, or cut off from this window */
                }
            }
            resolve(value);
        }
        const onBlur = () => {
            left = true; // the popup has the focus
        };
        const onFocus = () => {
            // Back here: the popup was closed, or the user clicked this window. The answer, if any, is on its way.
            if (left) timer = window.setTimeout(() => finish(null), GIVE_UP_AFTER_MS);
        };
        channel.onmessage = (event: MessageEvent<unknown>) => {
            if (typeof event.data === "string") finish(new URLSearchParams(event.data.replace(/^#/, "")));
        };
        window.addEventListener("blur", onBlur);
        window.addEventListener("focus", onFocus);
    });
}

/** The claims of a JWT, unchecked: only to compare the nonce. The server checks the signature. */
function claimsOf(idToken: string): Record<string, unknown> {
    const part = idToken.split(".")[1] ?? "";
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (c) => c.charCodeAt(0)))) as Record<string, unknown>;
}

/** The ID token in Google's answer, or null if the user said no. Throws if it is not the answer to this sign-in. */
function tokenFrom(result: URLSearchParams, state: string, nonce: string): string | null {
    const error = result.get("error");
    if (error === "access_denied" || error === "user_cancelled") return null;
    if (error) throw new Error(`Google-inloggningen misslyckades (${error}).`);
    const token = result.get("id_token");
    // The nonce shows that the token was made for this sign-in, and was not slipped in from another one
    if (result.get("state") !== state || !token || claimsOf(token).nonce !== nonce) {
        throw new Error("Google-inloggningen kunde inte godkännas.");
    }
    return token;
}

/** Kept in sessionStorage while this window is at Google. google-callback.html uses the same key, and adds the answer. */
const REDIRECT_KEY = "google-redirect";

interface Redirect {
    state: string;
    nonce: string;
    purpose: Purpose;
    /** The page to come back to */
    returnTo: string;
    /** The #fragment from Google */
    answer?: string;
}

/** Read once, when the app starts, and removed at the same time: the token is not left behind */
let redirect: Redirect | null = null;
try {
    redirect = JSON.parse(sessionStorage.getItem(REDIRECT_KEY) ?? "null") as Redirect | null;
    sessionStorage.removeItem(REDIRECT_KEY);
} catch {
    /* no storage: then there was no redirect either */
}

function returned(purpose: Purpose): Promise<string | null> | null {
    if (redirect?.answer === undefined || redirect.purpose !== purpose) return null;
    const { answer: fragment, state, nonce } = redirect;
    redirect = null;
    return (async () => tokenFrom(new URLSearchParams(fragment.replace(/^#/, "")), state, nonce))();
}

/** Leaves the app for Google. Resolves (to null) only if the user goes back and the browser had kept the page. */
function goTo(url: string, saved: Redirect): Promise<null> {
    sessionStorage.setItem(REDIRECT_KEY, JSON.stringify(saved));
    return new Promise((resolve) => {
        const onShow = (event: PageTransitionEvent) => {
            if (!event.persisted) return;
            window.removeEventListener("pageshow", onShow);
            sessionStorage.removeItem(REDIRECT_KEY);
            resolve(null);
        };
        window.addEventListener("pageshow", onShow);
        window.location.assign(url);
    });
}

/**
 * Opens Google's sign-in. Resolves to the ID token, or null if the user gave up.
 * In a browser it is a popup, opened before anything is awaited, so that it counts as part of the click and is not
 * blocked. In an installed app it is this window: a popup there (on an iPhone) gives the focus back at once, which
 * looks as if the user gave up. The answer then comes from returned(), when the app has started again.
 */
async function idToken(purpose: Purpose): Promise<string | null> {
    const state = random();
    const nonce = random();
    const params = new URLSearchParams({
        client_id: clientId!,
        redirect_uri: `${window.location.origin}/google-callback.html`,
        response_type: "id_token",
        scope: "openid email profile",
        prompt: "select_account",
        state,
        nonce,
    });
    const url = `${AUTH_URL}?${params.toString()}`;
    if (isInstalled()) {
        return goTo(url, { state, nonce, purpose, returnTo: window.location.pathname + window.location.search });
    }
    const popup = openPopup(url);
    if (!popup) throw new Error("Webbläsaren stoppade inloggningsfönstret. Tillåt popup-fönster för sidan och försök igen.");

    const result = await answer(state, popup);
    return result && tokenFrom(result, state, nonce);
}

function Icon({ className }: { className?: string }) {
    return (
        <svg aria-hidden="true" viewBox="0 0 48 48" className={className}>
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
    );
}

export const google: Provider = { id: "google", label: "Google", enabled: Boolean(clientId), credential: idToken, returned, Icon };
