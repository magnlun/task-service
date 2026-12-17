import { WrenchScrewdriverIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { useEffect, useState } from "react";
import DebugPanel from "./DebugPanel";

type Props = React.ComponentProps<typeof DebugPanel>;

/** A round button in the bottom right corner that opens the connection log. Shown to admins only. */
export default function AdminTools(props: Props) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {open && (
        <section
          aria-label="Adminverktyg"
          className="fixed right-4 bottom-20 z-50 max-h-[70vh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-xl border border-gray-200 bg-white p-4 shadow-xl dark:border-white/10 dark:bg-gray-800"
        >
          <h2 className="mb-3 text-sm/6 font-semibold">Anslutning och logg</h2>
          <DebugPanel {...props} />
        </section>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Adminverktyg"
        className="fixed right-4 bottom-4 z-50 grid size-12 place-items-center rounded-full bg-indigo-600 text-white shadow-lg hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        {open ? <XMarkIcon aria-hidden="true" className="size-6" /> : <WrenchScrewdriverIcon aria-hidden="true" className="size-6" />}
        <span className="sr-only">Adminverktyg</span>
      </button>
    </>
  );
}
