import type { usePush } from "../hooks/usePush";
import Checkbox from "../ui/Checkbox";
import Message from "../ui/Message";
import Muted from "../ui/Muted";

/** Turns notifications to this device on or off. Renders nothing where they can not be used. */
export default function PushSetting({ push }: { push: ReturnType<typeof usePush> }) {
  if (push.status === "unavailable") return null;
  if (push.status === "blocked") {
    return <Muted className="mt-1">Notiser är blockerade för appen. Tillåt dem i enhetens inställningar och starta om appen.</Muted>;
  }
  const on = push.status === "on";
  return (
    <>
      <label className="mt-2 flex cursor-pointer items-center gap-x-2 text-sm/6">
        <Checkbox checked={on}
                  title="Skicka notiser till den här enheten"
                  onChange={() => void (on ? push.disable() : push.enable())} />
        Skicka notiser till den här enheten
      </label>
      <Message text={push.error} />
    </>
  );
}
