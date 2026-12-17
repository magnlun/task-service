import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import type { Settings } from "../types";

/** What is used if the settings can not be loaded */
export const DEFAULTS: Settings = { sessionLength: "12h", defaultView: "month", showDone: false, notifyByDefault: false };

/** The user's settings. null while they load. A change shows at once and is undone if the server says no. */
export function useSettings(token: string) {
    const [settings, setSettings] = useState<Settings | null>(null);
    const [error, setError] = useState("");

    useEffect(() => {
        let cancelled = false;
        api<Settings>("/api/settings/", { token })
            .then((loaded) => !cancelled && setSettings(loaded))
            .catch((err) => !cancelled && setError(errorText(err)));
        return () => {
            cancelled = true;
        };
    }, [token]);

    async function update(changes: Partial<Settings>) {
        const before = settings ?? DEFAULTS;
        setSettings({ ...before, ...changes });
        setError("");
        try {
            setSettings(await api<Settings>("/api/settings/", { token, method: "PATCH", body: changes }));
        } catch (err) {
            setSettings(before);
            setError(errorText(err));
        }
    }

    return { settings: settings ?? (error ? DEFAULTS : null), error, update };
}