import { formatTimeLeft } from "../dates";
import { askPermission, showNotification } from "../notify";
import Button from "../ui/Button";

interface Props {
  connected: boolean;
  secondsLeft: number | null;
  log: string[];
  onPing: () => void;
  onLog: (line: string) => void;
}

/** Connection details and things to try. Only admins get here (see AdminTools). */
export default function DebugPanel({ connected, secondsLeft, log, onPing, onLog }: Props) {
  async function testNotification() {
    onLog(`notisbehörighet: ${await askPermission()}`);
    onLog(await showNotification("Test", "Om du ser detta fungerar notiser"));
  }

  return (
    <div className="space-y-4 text-sm/6">
      <p>
        Status: <strong>{connected ? "ansluten" : "frånkopplad"}</strong>
        {secondsLeft !== null && <span className="text-gray-500 dark:text-gray-400"> · tid kvar {formatTimeLeft(secondsLeft)}</span>}
      </p>
      <div className="flex gap-x-2">
        <Button onClick={onPing}>Skicka ping</Button>
        <Button onClick={testNotification}>Testa notis</Button>
      </div>
      <pre className="max-h-80 overflow-auto rounded-md bg-gray-50 p-3 text-xs/5 break-all whitespace-pre-wrap dark:bg-white/5">
        {log.join("\n")}
      </pre>
    </div>
  );
}
