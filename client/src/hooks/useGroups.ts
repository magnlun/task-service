import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "../api";
import type { Group } from "../types";

/** The user's groups. Reloads when refreshKey changes. */
export function useGroups(token: string, refreshKey: number) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setGroups(await api<Group[]>("/api/groups/", { token }));
      setError("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoaded(true);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  /** Returns true if the group was created */
  async function create(name: string): Promise<Group | undefined> {
    try {
      let group = await api<Group>("/api/groups/", { token, method: "POST", body: { name } });
      await load();
      return group;
    } catch (err) {
      setError(errorText(err));
      return undefined;
    }
  }

  /** Renames a group: shown at once, undone if the server says no. Throws the server's answer then. */
  async function rename(groupId: string, name: string) {
    const before = groups;
    setGroups((list) => list.map((g) => (g.id === groupId ? { ...g, name } : g)));
    try {
      await api<Group>(`/api/groups/${groupId}/`, { token, method: "PATCH", body: { name } });
    } catch (err) {
      setGroups(before);
      throw err;
    }
    await load(); // the list is sorted by name
  }

  return { groups, loaded, error, create, rename };
}
