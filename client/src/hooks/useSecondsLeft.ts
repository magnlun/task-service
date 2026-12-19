import { useEffect, useState } from "react";
import { nowMs } from "../dates";

/** Seconds until the deadline (a timestamp in ms), counting down. null without a deadline. */
export function useSecondsLeft(deadline: number | null) {
  const [now, setNow] = useState(nowMs());

  useEffect(() => {
    setNow(nowMs());
    const timer = setInterval(() => setNow(nowMs()), 1000);
    return () => clearInterval(timer);
  }, [deadline]);

  return deadline === null ? null : Math.max(0, Math.round((deadline - now) / 1000));
}
