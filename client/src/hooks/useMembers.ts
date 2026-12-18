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

/**
 * Who can be picked as responsible, sorted. Normally that is the members, but the current one is kept even if
 * they have just left, so a picker never shows the wrong person.
 */
export function assignableNames(members: string[] | null, current: string | null): string[] {
  const names = new Set(members ?? []);
  if (current) names.add(current);
  return [...names].sort();
}
