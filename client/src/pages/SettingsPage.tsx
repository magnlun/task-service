import { getRouteApi } from "@tanstack/react-router";
import type { SessionLength } from "../types";
import { useAccount } from "../hooks/useAccount";
import { useSession } from "../session-context";
import Message from "../ui/Message";
import Muted from "../ui/Muted";
import PasswordForm from "../settings/PasswordForm";
import ProfileForm from "../settings/ProfileForm";
import Select from "../ui/Select";
import type { View } from "../tasks/ViewSwitch";
import Checkbox from "../ui/Checkbox";
import AccountProviders from "../settings/AccountProviders";
import PushSetting from "../settings/PushSetting";
import DeleteAccount from "../settings/DeleteAccount";

const SESSION_LENGTHS: { value: SessionLength; label: string }[] = [
    { value: "12h", label: "12 timmar" },
    { value: "1d", label: "1 dag" },
    { value: "7d", label: "7 dagar" },
    { value: "30d", label: "30 dagar" },
];

const VIEWS: { value: View; label: string }[] = [
    { value: "month", label: "Månad" },
    { value: "flow", label: "Flöde" },
];

const route = getRouteApi("/app/settings");

/** The page at /settings */
export default function SettingsPage() {
    const { token, live, push, settings, settingsError, updateSettings, onRenamed, onAccountDeleted } = useSession();
    const { account, loadError, saveProfile, changePassword, deleteAccount, linkProvider, unlinkProvider } = useAccount(token, route.useLoaderData(), onRenamed);
    if (!settings) return <Muted>Laddar…</Muted>;

    return (
        <section className="max-w-md space-y-8">
            <h1 className="text-xl/8 font-semibold">Inställningar</h1>
            <Message text={settingsError} />
            <Message text={loadError} error />
            {account && <ProfileForm account={account} onSave={saveProfile} />}
            {account?.hasPassword && <PasswordForm onChange={changePassword} />}
            {account && <AccountProviders account={account} onLink={linkProvider} onUnlink={unlinkProvider} />}

            <div>
                <h2 className="text-sm/6 font-semibold">Hur länge ska jag vara inloggad?</h2>
                <Muted className="mb-2">
                    Räknat från din senaste aktivitet. Gäller alla dina inloggningar och börjar gälla direkt.
                </Muted>
                <Select
                    label="Sessionslängd"
                    value={settings.sessionLength}
                    options={SESSION_LENGTHS}
                    onChange={(value) => updateSettings({ sessionLength: value as SessionLength })}
                />
            </div>

            <div>
                <h2 className="text-sm/6 font-semibold">Standardvy för uppgifter</h2>
                <Muted className="mb-2">Visas när du öppnar en grupp.</Muted>
                <Select
                    label="Standardvy"
                    value={settings.defaultView}
                    options={VIEWS}
                    onChange={(value) => updateSettings({ defaultView: value as View })}
                />
            </div>
            <label className="mt-3 flex cursor-pointer items-center gap-x-2 text-sm/6">
                <Checkbox checked={settings.showDone}
                          title={"Visa klara uppgifter i flödet"}
                          onChange={() => void updateSettings({ showDone: !settings.showDone })} />
                Visa klara uppgifter i flödet
            </label>
            <div>
                <h2 className="text-sm/6 font-semibold">Notiser</h2>
                <PushSetting push={push} anyBellOn={live.notifyIds.length > 0} />
                <label className="mt-2 flex cursor-pointer items-center gap-x-2 text-sm/6">
                    <Checkbox checked={settings.notifyByDefault}
                              title={"Skicka notiser från nya grupper"}
                              onChange={() => void updateSettings({ notifyByDefault: !settings.notifyByDefault })} />
                    Skicka notiser från nya grupper
                </label>
                <Muted className="mt-1">Gäller grupper du skapar eller blir inbjuden till härefter. Klockan i listan styr varje grupp.</Muted>
            </div>
            {account && <DeleteAccount account={account} onDelete={deleteAccount} onDeleted={onAccountDeleted} />}
        </section>
    );
}