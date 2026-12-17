import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "../api";
import type { Member } from "../types";

/** Usernames of the members of one group. null while loading. */
export function useMembers(token: string, groupId: string, refreshKey: number) {
  const [members, setMembers] = useState<string[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api<{ members: Member[] }>(`/api/groups/${groupId}/members/`, { token });
      setMembers(data.members.map((m) => m.username));
      setError("");
    } catch (err) {
      setError(errorText(err));
    }
  }, [token, groupId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return { members, error, reload: load };
}
