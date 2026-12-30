import { useState } from "react";
import type { Loaded } from "../loaders";

/**
 * What a route loader fetched, as state, so that a change can show before the server has answered. Every time the
 * loader has run its answer replaces the state. If it failed, what was shown stays and only the error is new.
 */
export function useLoaded<T>(loaded: Loaded<T> | null | undefined) {
  const [seen, setSeen] = useState(loaded);
  const [data, setData] = useState<T | null>(loaded?.data ?? null);
  const [error, setError] = useState(loaded?.error ?? "");

  if (loaded && loaded !== seen) {
    setSeen(loaded);
    if (loaded.data !== null) setData(loaded.data);
    setError(loaded.error);
  }

  return { data, setData, error, setError };
}
