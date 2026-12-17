import { useEffect, useState } from "react";

/** Seconds until the deadline (a timestamp in ms), counting down. null without a deadline. */
export function useSecondsLeft(deadline: number | null) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  return deadline === null ? null : Math.max(0, Math.round((deadline - now) / 1000));
}
