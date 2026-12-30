import { useRouter } from "@tanstack/react-router";
import { useMemo } from "react";

/**
 * Run the route loaders again. What is on screen stays until the answers are here. Each resolves when they are.
 * Something that is already being loaded is started over, so the answer is never older than the call.
 */
export function useReload() {
  const router = useRouter();
  return useMemo(
    () => ({
      /** Whether something is being loaded. Its answer can be older than an event that arrives now, and replace it. */
      isLoading: () => router.state.status === "pending" || router.state.matches.some((match) => match.isFetching),
      /** Everything on the current page */
      reloadAll: () => router.invalidate({ sync: true }),
      /** The groups and the settings */
      reloadApp: () => router.invalidate({ sync: true, filter: (match) => match.routeId === "/app" }),
      /** The members and tasks of a group, if it is the one that is open (or being opened) */
      async reloadGroup(groupId: string) {
        const [, section, openId] = router.latestLocation.pathname.split("/");
        if (section !== "groups" || openId !== groupId) return;
        await router.invalidate({ sync: true, filter: (match) => match.routeId === "/app/groups/$groupId" });
      },
    }),
    [router],
  );
}
