import { useState } from "react";
import { ApiError, api, errorText } from "../api";
import { clearSession, loadSession, saveSession, type Session } from "../session";
import { providers } from "../providers";

type ExternalAnswer = { token: string; username: string } | { needsEmail: true; pending: string };

/** Logging in and out, and remembering the session. Opening the socket is up to useLiveSession. */
export function useAuth() {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pendingExternal, setPendingExternal] = useState<string | null>(null);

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
      setError(err instanceof ApiError && err.status === 400 ? "Fel användarnamn eller lösenord." : errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function register(username: string, email: string, password: string) {
    setBusy(true);
    setError("");
    try {
      await api("/api/register/", { method: "POST", body: { username, email, password } });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
      return;
    }
    await login(username, password);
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
      const res = await api<{ token: string; username: string }>("/api/login/external/email/", {
        method: "POST",
        body: { pending: pendingExternal, email },
      });
      setPendingExternal(null);
      start({ token: res.token, username: res.username });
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
  };
}
