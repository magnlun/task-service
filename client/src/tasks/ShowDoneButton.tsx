import { CheckCircleIcon } from "@heroicons/react/24/outline";
import RoundButton from "../ui/CircleButton";

interface Props {
  /** Whether finished tasks are shown (the user's setting) */
  showDone: boolean;
  onChange: (show: boolean) => void;
}

/** A round button that shows or hides finished tasks in the flow view. Highlighted while they are shown. */
export default function ShowDoneButton({ showDone, onChange }: Props) {
  const label = showDone ? "Dölj klara" : "Visa klara";
  return (
    <RoundButton aria-label={label} tooltip={label} aria-pressed={showDone} filled={showDone}
                 onClick={() => onChange(!showDone)}>
      <CheckCircleIcon aria-hidden="true" className="size-4" />
    </RoundButton>
  );
}
