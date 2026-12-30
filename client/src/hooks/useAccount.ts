import { api } from "../api";
import { linkIdentity, type Loaded } from "../loaders";
import { providers } from "../providers";
import type { Account } from "../types";
import { useLoaded } from "./useLoaded";

/** The account, and changing it. loaded comes from the route loader. */
export function useAccount(token: string, loaded: Loaded<Account> | null, onRenamed: (username: string) => void) {
    const { data: account, setData: setAccount, error: loadError } = useLoaded(loaded);

    /** Throws if the server says no. A new email comes back as pendingEmail until it is confirmed. */
    async function saveProfile(changes: Partial<Account>): Promise<Account> {
        const before = account;
        const saved = await api<Account>("/api/account/", { token, method: "PATCH", body: changes });
        setAccount(saved);
        if (before && saved.username !== before.username) onRenamed(saved.username);
        return saved;
    }

    async function changePassword(currentPassword: string, newPassword: string) {
        await api("/api/account/password/", { token, method: "POST", body: { currentPassword, newPassword } });
    }

    /** For good. The proof is the password, or the username for an account without one. Throws if the server says no. */
    async function deleteAccount(proof: string) {
        const body = account?.hasPassword ? { password: proof } : { username: proof };
        await api("/api/account/", { token, method: "DELETE", body });
    }

    async function linkProvider(providerId: string) {
        const credential = await providers.find((p) => p.id === providerId)?.credential("link");
        if (!credential) return; // the user gave up
        setAccount(await linkIdentity(token, providerId, credential));
    }

    async function unlinkProvider(providerId: string) {
        setAccount(await api<Account>(`/api/account/identities/${providerId}/`, { token, method: "DELETE" }));
    }

    return { account, loadError, saveProfile, changePassword, deleteAccount, linkProvider, unlinkProvider };
}
