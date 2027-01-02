import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { persistQueryClient } from "@tanstack/query-persist-client-core";
import { hashKey, QueryClient } from "@tanstack/react-query";
import { del, get, set } from "idb-keyval";
import { api, ApiError, errorText } from "./api";
import type { Loaded } from "./loaders";

// Only there to not fetch again when the loaders rerun to show what was just fetched
const JUST_FETCHED = 5_000;

export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            gcTime: Infinity,
            retry: false,
            // The default pauses fetching when offline, which would leave a loader waiting
            networkMode: "always",
        },
    },
});

// The cache is kept in IndexedDB too, so it is there the next time the app is started
const [, restoring] = persistQueryClient({
    queryClient,
    persister: createAsyncStoragePersister({
        storage: { getItem: (key) => get<string>(key), setItem: (key, value) => set(key, value), removeItem: (key) => del(key) },
        key: "query-cache",
    }),
    maxAge: Infinity, // never too old to show: it is fetched again in the background
    buster: "1", // change this when the API answers change shape, to throw away what is stored
    // The default would leave out data whose latest fetch failed
    dehydrateOptions: { shouldDehydrateQuery: (query) => query.state.data !== undefined },
});
// If the storage can't be used, load from the server as usual
const restored = restoring.catch(() => {});

// Asks the browser not to throw the storage away when the device is low on space
void navigator.storage?.persist?.().catch(() => {});

/** The invalidated queries, each with a number that changes every time it is invalidated */
const invalidated = new Map<string, number>();
let invalidations = 0;

let onNewData = () => {};
/** Called when a fetch in the background changed what is cached (see router.tsx) */
export function setOnNewData(listener: () => void) {
    onNewData = listener;
}

/** No longer allowed, or gone: the cached copy must not be shown */
const isRefusal = (err: unknown) => err instanceof ApiError && [401, 403, 404].includes(err.status);

/**
 * GET with the cache. Cached: answers at once and fetches in the background. Not cached, or invalidated: waits for the
 * server, and falls back to the cached copy if it cannot be reached. The token is part of the key, so users never see
 * each other's data.
 * cacheAs: what to cache the answer as, for a path that changes (with the date) while it asks for the same thing.
 */
export async function cachedGet<T>(path: string, token: string, cacheAs = path): Promise<Loaded<T>> {
    await restored;
    const queryKey = [token, cacheAs];
    const hash = hashKey(queryKey);
    const mark = invalidated.get(hash);
    const options = {
        queryKey,
        queryFn: () => api<T>(path, { token }),
        staleTime: mark === undefined ? JUST_FETCHED : 0,
    };
    const shown = queryClient.getQueryData<T>(queryKey);
    const drop = () => queryClient.removeQueries({ queryKey, exact: true });

    if (shown !== undefined && mark === undefined) {
        queryClient.fetchQuery(options).then(
            () => {
                // An answer equal to the cached one keeps the same object (structural sharing)
                if (queryClient.getQueryData(queryKey) !== shown) onNewData();
            },
            (err) => {
                if (!isRefusal(err)) return; // offline, blocked, 500: keep showing the cached copy
                drop();
                onNewData();
            }
        );
        return { data: shown, error: "" };
    }

    try {
        const fetched = await queryClient.fetchQuery(options);
        // Invalidated while we waited: the answer may be from before the change
        if (invalidated.get(hash) !== mark) return cachedGet<T>(path, token, cacheAs);
        invalidated.delete(hash);
        return { data: queryClient.getQueryData<T>(queryKey) ?? fetched, error: "" };
    } catch (err) {
        if (invalidated.get(hash) !== mark) return cachedGet<T>(path, token, cacheAs);
        if (isRefusal(err)) drop();
        else if (shown !== undefined) return { data: shown, error: "" };
        return { data: null, error: errorText(err) };
    }
}

/**
 * Makes the next load wait for the server. For live events, pull to refresh and after changes.
 * matches: which API paths, all of them if left out. The cached copies are kept, for when the server can't be reached.
 */
export function invalidateCache(matches: (path: string) => boolean = () => true) {
    const predicate = (query: { queryKey: readonly unknown[] }) => matches(String(query.queryKey[1]));
    for (const query of queryClient.getQueryCache().findAll({ predicate })) invalidated.set(query.queryHash, ++invalidations);
    // A request already on its way may have been answered before the change: don't reuse it
    void queryClient.cancelQueries({ predicate });
}