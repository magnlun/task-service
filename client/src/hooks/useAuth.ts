import { useState } from "react";
import { ApiError, api, errorText } from "../api";
import { clearSession, loadSession, saveSession, type Session } from "../session";
import { providers } from "../providers";

type ExternalAnswer =
  | { token: string; username: string }
  | { needsEmail: true; pending: string }
  | { needsConfirmation: true; email: string };

/** A new account that may log in once the link mailed to it is opened */
export interface AwaitingConfirmation {
  /** Where the link went, if known */
  email: string;
  /** Kept only so the mail can be sent again (a password login). Never stored. */
  credentials?: { username: string; password: string };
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

  function start(next: Session) {
    saveSession(next);
    setSession(next);
  }

  async function login(user: string, password: string) {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ token: string }>("/api/login/", {
        method: "POST",
        body: { username: user, password },
      });
      start({ token: res.token, username: user });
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
    if (token) void api("/api/logout/", { token, method: "POST" }).catch(() => {}); // it expires anyway
  }

  function rename(username: string) {
    if (!session) return;
    start({ ...session, username });
  }

  /** The Microsoft popup gives an ID token, which the server checks and swaps for a session like any login */
  async function loginWithProvider(providerId: string) {
    setBusy(true);
    setError("");
    try {
      const credential = await providers.find((p) => p.id === providerId)?.credential();
      if (!credential) return;
      const res = await api<ExternalAnswer>(`/api/login/${providerId}/`, { method: "POST", body: { credential } })
      if ("needsEmail" in res) {
        setPendingExternal(res.pending);
      }
      else if ("needsConfirmation" in res) {
        setAwaiting({ email: res.email });
      }
      else {
        start({ token: res.token, username: res.username });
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
      if ("needsConfirmation" in res) setAwaiting({ email: res.email });
      else if ("token" in res) start({ token: res.token, username: res.username });
    } catch (err) {
      const taken = err instanceof ApiError && err.status === 400 && (err.body as { email?: string[] } | null)?.email;
      setError(
          taken
              ? "Den e-postadressen används redan av ett konto. Logga in med användarnamn och lösenord och och koppla den andra inloggningen under Inställningar."
              : errorText(err),
      );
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
    awaiting,
    resendConfirmation,
    stopAwaiting,
    /** Start a session the server has already made, e.g. by opening a confirmation link */
    signedIn: (token: string, username: string) => start({ token, username }),
  };
}
