import { CalendarDaysIcon, QueueListIcon } from "@heroicons/react/24/outline";
import RoundButton from "../ui/CircleButton";

export type View = "month" | "flow";

interface Props {
  view: View;
  onChange: (view: View) => void;
}

/** A round button that switches between the month view and the flow view. It shows the view it switches to. */
export default function ViewSwitch({ view, onChange }: Props) {
  const next: View = view === "month" ? "flow" : "month";
  const label = next === "flow" ? "Visa som flöde" : "Visa som månad";
  const Icon = next === "flow" ? QueueListIcon : CalendarDaysIcon;
  return (
    <RoundButton aria-label={label} tooltip={label} onClick={() => onChange(next)}>
      <Icon aria-hidden="true" className="size-4" />
    </RoundButton>
  );
}
