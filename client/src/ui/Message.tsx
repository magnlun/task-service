interface Props {
  text: string;
  /** Errors are red, anything else green */
  error?: boolean;
  className?: string;
}

/** A line of feedback. Renders nothing when the text is empty. */
export default function Message({ text, error = true, className = "" }: Props) {
  if (!text) return null;
  const color = error ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400";
  return (
    <p role={error ? "alert" : "status"} className={`text-sm/6 ${color} ${className}`}>
      {text}
    </p>
  );
}
