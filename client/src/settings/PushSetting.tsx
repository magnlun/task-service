import { useState } from "react";
import type { usePush } from "../hooks/usePush";
import Button from "../ui/Button";
import Checkbox from "../ui/Checkbox";
import Message from "../ui/Message";
import Muted from "../ui/Muted";

/** Turns notifications to this device on or off. Renders nothing where they can not be used. */
export default function PushSetting({ push, anyBellOn }: { push: ReturnType<typeof usePush>; anyBellOn: boolean }) {
  const [testing, setTesting] = useState(false);
  const [sent, setSent] = useState(false);

  async function test() {
    setTesting(true);
    setSent(false);
    setSent(await push.test());
    setTesting(false);
  }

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
      {on && !anyBellOn && (
        <Muted className="mt-1">Klockan är inte på för någon grupp, så just nu får du bara notiser om inbjudningar.</Muted>
      )}
      {on && (
        <Button type="button" className="mt-2" disabled={testing} onClick={() => void test()}>
          Skicka testnotis
        </Button>
      )}
      <Message text={push.error} className="mt-1" />
      <Message text={on && sent ? "Skickad. Den bör komma inom några sekunder." : ""} error={false} className="mt-1" />
    </>
  );
}
