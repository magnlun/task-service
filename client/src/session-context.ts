import { createContext, useContext } from "react";
import type { useLiveSession } from "./hooks/useLiveSession";
import type { usePush } from "./hooks/usePush";
import type { Group, Settings } from "./types";

/** What the pages under the signed-in layout need from it */
export interface SessionContextValue {
  token: string;
  groups: Group[];
  groupsLoaded: boolean;
  /** Renames a group. Throws if the server says no. */
  renameGroup: (groupId: string, name: string) => Promise<void>;
  live: ReturnType<typeof useLiveSession>;
  push: ReturnType<typeof usePush>;
  /** null while loading */
  settings: Settings | null;
  settingsError: string;
  updateSettings: (changes: Partial<Settings>) => Promise<void>;
  /** After the username was changed: update what is shown and saved */
  onRenamed: (username: string) => void;
  /** After the account was deleted: forget the session and go to the login page */
  onAccountDeleted: () => void;
}

export const SessionContext = createContext<SessionContextValue | null>(null);

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside the signed-in layout");
  return value;
}
