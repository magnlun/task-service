/** Shown when a connection that worked has dropped. It is retried automatically. */
export default function ConnectionBanner() {
  return (
    <p
      role="status"
      className="rounded-md bg-yellow-50 px-3 py-2 text-sm/6 text-yellow-800 dark:bg-yellow-400/10 dark:text-yellow-500"
    >
      Anslutningen bröts. Försöker ansluta igen…
    </p>
  );
}
