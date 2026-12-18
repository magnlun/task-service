import {Dialog} from "../ui/Dialog";
import {useState} from "react";

const WARN_SECONDS = 5 * 60;

/** Warns when the session is about to end. Renders nothing otherwise. */
export default function SessionWarning({ secondsLeft }: { secondsLeft: number | null }) {
  const [dismissedWarning, setDismissedWarning] = useState<boolean>(false);

  if (secondsLeft === null) return null;
  const text = `Sessionen går ut om (${Math.floor(secondsLeft / 60)} min ${secondsLeft % 60} s kvar).`;
  return <Dialog open={!dismissedWarning && secondsLeft <= WARN_SECONDS} setOpen={(open) => setDismissedWarning(!open)} subject={"Sessionen går snart ut"} text={text} />;
}
