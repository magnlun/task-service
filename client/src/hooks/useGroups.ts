import { api, errorText } from "../api";
import { sortGroups, type Loaded } from "../loaders";
import type { Group, ServerMessage } from "../types";
import { useLoaded } from "./useLoaded";
import { useReload } from "./useReload";

/** The user's groups. loaded comes from the route loader: undefined until it has run. */
export function useGroups(token: string, loaded: Loaded<Group[]> | undefined) {
  const { data: groups, setData: setGroups, error, setError } = useLoaded(loaded);
  const { reloadApp } = useReload();

  /** Returns the group if it was created */
  async function create(name: string): Promise<Group | undefined> {
    try {
      const group = await api<Group>("/api/groups/", { token, method: "POST", body: { name } });
      await reloadApp();
      return group;
    } catch (err) {
      setError(errorText(err));
      return undefined;
    }
  }

  /** Renames a group: shown at once, undone if the server says no. Throws the server's answer then. */
  async function rename(groupId: string, name: string) {
    const before = groups;
    setGroups((list) => list?.map((g) => (g.id === groupId ? { ...g, name } : g)) ?? null);
    try {
      await api<Group>(`/api/groups/${groupId}/`, { token, method: "PATCH", body: { name } });
    } catch (err) {
      setGroups(before);
      throw err;
    }
    await reloadApp(); // the list is sorted by name
  }

  /** Shows a live event about the groups. False if the list has to be loaded instead (see useLiveEvents). */
  function apply(msg: ServerMessage): boolean {
    if (groups === null) return false;
    switch (msg.type) {
      case "group.updated": {
        const { groupId, data } = msg.payload;
        if (!groups.some((g) => g.id === groupId)) return false;
        setGroups((list) => list && sortGroups(list.map((g) => (g.id === groupId ? { ...g, name: data.name } : g))));
        return true;
      }
      case "group.deleted":
      case "group.left":
        setGroups((list) => list && list.filter((g) => g.id !== msg.payload.groupId));
        return true;
      case "group.created":
      case "group.invited": {
        const { groupId, name } = msg.payload;
        setGroups((list) => list && sortGroups([...list.filter((g) => g.id !== groupId), { id: groupId, name }]));
        return true;
      }
      default:
        return false;
    }
  }

  return { groups: groups ?? [], loaded: loaded !== undefined, error, create, rename, apply };
}
