/** The logged-in session, kept in localStorage so it survives reloads. */
export interface Session {
  token: string;
  username: string;
}

const KEY = "session";

// Storage can be unavailable or full (private windows, blocked site data): never let it break the app

export function loadSession(): Session | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (value && typeof value === "object" && "token" in value && "username" in value) {
      const { token, username } = value;
      if (typeof token === "string" && typeof username === "string") return { token, username };
    }
  } catch {
    /* unreadable: treat as logged out */
  }
  return null;
}

export function saveSession(session: Session) {
  try {
    localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    /* the session then lasts until the page is reloaded */
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to do */
  }
}
