import { useEffect, useState } from "react";
import { errorText } from "../api";
import * as push from "../push";

/**
 * unavailable: not an installed app, no support, switched off on the server, or not known yet.
 * blocked: the user has said no in the system's own dialog, and only the phone's settings can change that.
 */
export type PushStatus = "unavailable" | "off" | "on" | "blocked";

/** Notifications to this device when the app is closed. Only offered in an installed app. */
export function usePush(token: string) {
  const [status, setStatus] = useState<PushStatus>("unavailable");
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [declined, setDeclined] = useState(push.hasDeclined);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!push.isInstalled() || !push.pushSupported()) return;
    let cancelled = false;

    async function start() {
      const key = await push.fetchPublicKey(token);
      const existing = await push.currentSubscription();
      if (cancelled) return;
      const usable = existing !== null && key !== null && push.usesKey(existing, key);
      if (existing && !usable) await existing.unsubscribe();
      if (usable) await push.saveSubscription(token, existing);
      if (cancelled || key === null) return;
      setPublicKey(key);
      setStatus(Notification.permission === "denied" ? "blocked" : usable ? "on" : "off");
    }

    start().catch((err) => console.error("push", err)); // tried again the next time the app starts
    return () => {
      cancelled = true;
    };
  }, [token]);

  function decline(value: boolean) {
    push.setDeclined(value);
    setDeclined(value);
  }

  /** Must be called from a click: iOS shows its dialog only then. Returns whether it is now on. */
  async function enable(): Promise<boolean> {
    if (publicKey === null) return false;
    setError("");
    try {
      const permission = await Notification.requestPermission(); // first: nothing may be awaited before it
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "blocked" : "off");
        return false;
      }
      await push.subscribe(token, publicKey);
      decline(false);
      setStatus("on");
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  async function disable() {
    setError("");
    try {
      await push.unsubscribe(token);
      decline(true);
      setStatus("off");
    } catch (err) {
      setError(errorText(err));
    }
  }

  /** Returns whether the push service took it. Otherwise the reason is in error. */
  async function test(): Promise<boolean> {
    setError("");
    try {
      await push.sendTest(token);
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  return { status, declined, error, test, enable, disable, decline: () => decline(true) };
}
