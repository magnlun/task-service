import { useState } from "react";
import type { usePush } from "../hooks/usePush";
import Button from "../ui/Button";
import { Dialog, DialogText } from "../ui/Dialog";
import Message from "../ui/Message";

interface Props {
  push: ReturnType<typeof usePush>;
  /** Notifications were turned on from here */
  onEnabled: () => void;
}

/** Asks once, in an installed app, if the user wants notifications. Our own question comes first because
 * the system's dialog needs a click, and a no in that one can only be undone in the phone's settings. */
export default function PushPrompt({ push, onEnabled }: Props) {
  const [closed, setClosed] = useState(false); // by tapping outside: ask again the next time the app starts
  const [busy, setBusy] = useState(false);

  async function accept() {
    setBusy(true);
    if (await push.enable()) onEnabled();
    setBusy(false);
  }

  return (
    <Dialog
      open={push.status === "off" && !push.declined && !closed}
      setOpen={(open) => setClosed(!open)}
      subject="Vill du ha notiser?"
      text={
        <>
          <DialogText text="Få en notis på den här enheten när någon ändrar något i dina grupper, även när appen är stängd. Du kan ändra dig under Inställningar." />
          <Message text={push.error} className="mt-2" />
        </>
      }
      buttons={[
        <div key="buttons" className="flex flex-col gap-y-2">
          <Button variant="primary" disabled={busy} onClick={() => void accept()}>
            Ja, skicka notiser
          </Button>
          <Button disabled={busy} onClick={push.decline}>
            Nej tack
          </Button>
        </div>,
      ]}
    />
  );
}
