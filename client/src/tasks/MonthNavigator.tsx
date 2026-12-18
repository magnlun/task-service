import Button from "../ui/Button";

interface Props {
  label: string;
  /** Months from now: 0 is this month */
  offset: number;
  onChange: (offset: number) => void;
}

export default function MonthNavigator({ label, offset, onChange }: Props) {
  return (
    <div className="mt-4 flex items-center gap-x-2">
      <Button onClick={() => onChange(offset - 1)}>Föregående</Button>
      <h2 className="min-w-40 text-center text-sm/6 font-semibold capitalize">{label}</h2>
      <Button onClick={() => onChange(offset + 1)}>Nästa</Button>
      {offset !== 0 && <Button onClick={() => onChange(0)}>Idag</Button>}
    </div>
  );
}
