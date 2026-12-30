import { api, errorText } from "../api";
import type { Loaded } from "../loaders";
import type { Settings } from "../types";
import { useLoaded } from "./useLoaded";
import { useReload } from "./useReload";

/** What is used if the settings can not be loaded */
export const DEFAULTS: Settings = { sessionLength: "12h", defaultView: "month", showDone: false, notifyByDefault: false };

/** The user's settings. null while they load. A change shows at once and is undone if the server says no. */
export function useSettings(token: string, loaded: Loaded<Settings> | undefined) {
    const { data: settings, setData: setSettings, error, setError } = useLoaded(loaded);
    const { reloadAll, reloadApp } = useReload();

    async function update(changes: Partial<Settings>) {
        const before = settings ?? DEFAULTS;
        setSettings({ ...before, ...changes });
        setError("");
        try {
            setSettings(await api<Settings>("/api/settings/", { token, method: "PATCH", body: changes }));
        } catch (err) {
            setSettings(before);
            setError(errorText(err));
            return;
        }
        // The view decides which tasks the open group loads
        await (changes.defaultView ? reloadAll() : reloadApp());
    }

    return { settings: settings ?? (error ? DEFAULTS : null), error, update };
}
