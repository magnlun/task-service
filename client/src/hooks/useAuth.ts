import { useEffect, useRef, useState } from "react";
import { ApiError, api, errorText } from "../api";
import { clearSession, loadSession, saveSession, type Session } from "../session";
import { unsubscribe } from "../push";
import { providerLabel, providers } from "../providers";

type ExternalAnswer =
  | { token: string; username: string }
  | { needsEmail: true; pending: string }
  | { needsConfirmation: true; email: string }
  | { needsLink: true; provider: string; email: string; pending: string };

/** A sign-in with another service whose address an account already has. It is linked once the user logs in to that. */
export interface PendingLink {
  provider: string;
  email: string;
  /** The server's signed note of the sign-in, sent with the link request */
  pending: string;
}

/** A new account that may log in once the link mailed to it is opened */
export interface AwaitingConfirmation {
  /** Where the link went, if known */
  email: string;
  /** Kept only so the mail can be sent again (a password login). Never stored. */
  credentials?: { username: string; password: string };
}

const PENDING_LINK_KEY = "pending-link";

/** The link that was waiting when this window went to another service to sign in (see Provider.returned) */
function takePendingLink(): PendingLink | null {
  try {
    const link = JSON.parse(sessionStorage.getItem(PENDING_LINK_KEY) ?? "null") as PendingLink | null;
    sessionStorage.removeItem(PENDING_LINK_KEY);
    return link;
  } catch {
    return null;
  }
}

const isUnconfirmed = (err: unknown) =>
  err instanceof ApiError && err.status === 403 && (err.body as { code?: string } | null)?.code === "email_unconfirmed";

/** Logging in and out, and remembering the session. Opening the socket is up to useLiveSession. */
export function useAuth() {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pendingExternal, setPendingExternal] = useState<string | null>(null);
  const [awaiting, setAwaiting] = useState<AwaitingConfirmation | null>(null);
  const [pendingLink, setPendingLink] = useState<PendingLink | null>(takePendingLink);
  const attempt = useRef(0); // the latest sign-in with a service. The answer to an earlier one is ignored.

  function start(next: Session) {
    attempt.current += 1; // logged in, so a popup that is still open is too late
    saveSession(next);
    setSession(next);
  }

  /** A login succeeded. A sign-in waiting to be linked is linked first; if that fails the user stays logged out. */
  async function begin(next: Session) {
    if (pendingLink) {
      try {
        await api(`/api/account/identities/${pendingLink.provider}/`, {
          token: next.token,
          method: "POST",
          body: { pending: pendingLink.pending },
        });
      } catch (err) {
        void api("/api/logout/", { token: next.token, method: "POST" }).catch(() => {});
        setError(`Inloggningen lyckades, men ${providerLabel(pendingLink.provider)}-kontot kunde inte kopplas: ${errorText(err)}`);
        return;
      }
      setPendingLink(null);
    }
    start(next);
  }

  function askToLink(link: PendingLink) {
    setPendingExternal(null);
    if (pendingLink && pendingLink.provider !== link.provider) {
      // Already linking one service, and this one is not linked to the account either
      setError(`Det ${providerLabel(link.provider)}-kontot är inte heller kopplat. Logga in med användarnamn och lösenord.`);
      return;
    }
    setPendingLink(link);
  }

  async function login(user: string, password: string) {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ token: string }>("/api/login/", {
        method: "POST",
        body: { username: user, password },
      });
      await begin({ token: res.token, username: user });
    } catch (err) {
      if (isUnconfirmed(err)) setAwaiting({ email: "", credentials: { username: user, password } });
      else setError(err instanceof ApiError && err.status === 400 ? "Fel användarnamn eller lösenord." : errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function register(username: string, email: string, password: string) {
    setBusy(true);
    setError("");
    let res: { needsConfirmation: boolean; email: string };
    try {
      res = await api("/api/register/", { method: "POST", body: { username, email, password } });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
      return;
    }
    if (res.needsConfirmation) {
      setAwaiting({ email: res.email, credentials: { username, password } });
      setBusy(false);
    } else {
      await login(username, password);
    }
  }

  /** Mail the confirmation link again. Throws if the server says no. */
  async function resendConfirmation() {
    const credentials = awaiting?.credentials;
    if (!credentials) return;
    await api("/api/confirm-email/resend/", { method: "POST", body: credentials });
  }

  function stopAwaiting() {
    setAwaiting(null);
    setError("");
  }

  /** Forget the session here only. For when the server has already rejected the token. */
  function forget() {
    clearSession();
    setSession(null);
  }

  /** The user logs out: forget the session and end it on the server too */
  function logout() {
    const token = session?.token;
    forget();
    void unsubscribe().catch(() => {}); // the next user of this device is asked again
    if (token) void api("/api/logout/", { token, method: "POST" }).catch(() => {}); // it expires anyway
  }

  function rename(username: string) {
    if (!session) return;
    start({ ...session, username });
  }

  async function loginWithProvider(providerId: string) {
    try {
      // This window may be about to leave the app
      if (pendingLink) sessionStorage.setItem(PENDING_LINK_KEY, JSON.stringify(pendingLink));
    } catch {
      /* then only the linking is lost */
    }
    const provider = providers.find((p) => p.id === providerId);
    await finishProviderLogin(providerId, provider?.credential("login"), provider?.restartable);
    takePendingLink(); // still here, so it was not needed
  }

  // Back from a service that was opened in this window
  useEffect(() => {
    if (session) return;
    for (const provider of providers) {
      const credential = provider.returned?.("login");
      if (credential) void finishProviderLogin(provider.id, credential);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** The service gives an ID token, which the server checks and swaps for a session like any login */
  async function finishProviderLogin(providerId: string, answer: Promise<string | null> | undefined, restartable = false) {
    const mine = ++attempt.current;
    if (!restartable) setBusy(true);
    setError("");
    try {
      const credential = await answer;
      if (!credential || mine !== attempt.current) return;
      setBusy(true);
      const res = await api<ExternalAnswer>(`/api/login/${providerId}/`, { method: "POST", body: { credential } })
      if ("needsEmail" in res) {
        setPendingExternal(res.pending);
      }
      else if ("needsLink" in res) {
        askToLink(res);
      }
      else if ("needsConfirmation" in res) {
        setAwaiting({ email: res.email });
      }
      else {
        await begin({ token: res.token, username: res.username });
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function completeExternal(email: string) {
    if (pendingExternal === null) return;
    setBusy(true);
    setError("");
    try {
      const res = await api<ExternalAnswer>("/api/login/external/email/", {
        method: "POST",
        body: { pending: pendingExternal, email },
      });
      setPendingExternal(null);
      if ("needsLink" in res) askToLink(res);
      else if ("needsConfirmation" in res) setAwaiting({ email: res.email });
      else if ("token" in res) await begin({ token: res.token, username: res.username });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function cancelExternal() {
    setPendingExternal(null);
    setError("");
  }

  return {
    token: session?.token ?? null,
    username: session?.username ?? "",
    busy,
    error,
    clearError: () => setError(""),
    login,
    register,
    forget,
    logout,
    rename,
    loginWithProvider,
    pendingExternal: pendingExternal !== null,
    completeExternal,
    cancelExternal,
    pendingLink,
    cancelLink: () => {
      attempt.current += 1; // a popup that is still open would link it after all
      setPendingLink(null);
      setError("");
    },
    awaiting,
    resendConfirmation,
    stopAwaiting,
    /** Start a session the server has already made, e.g. by opening a confirmation link */
    signedIn: (token: string, username: string) => start({ token, username }),
  };
}
