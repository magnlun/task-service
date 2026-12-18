import Button from "../ui/Button";
import Muted from "../ui/Muted";

/** Shown while a saved session connects. The button is a way out if it never does. */
export default function ConnectingScreen({ onCancel }: { onCancel: () => void }) {
  return (
    <main className="grid min-h-screen place-items-center bg-white px-4 text-center dark:bg-gray-900">
      <div className="space-y-4">
        <Muted>Ansluter…</Muted>
        <Button onClick={onCancel}>Logga ut</Button>
      </div>
    </main>
  );
}
