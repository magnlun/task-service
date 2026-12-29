import { api } from "./api";

/**
 * Web push: notifications from the server to this device, which arrive also when the app is closed.
 * On an iPhone this only exists in an app that was added to the home screen.
 */

/** Opened as an installed app, not in a browser tab */
export function isInstalled(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia("(display-mode: standalone)").matches;
}

export function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** What the browser has, whether or not the server knows about it */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function fetchPublicKey(token: string): Promise<string | null> {
  return (await api<{ publicKey: string | null }>("/api/push/", { token })).publicKey;
}

function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const raw = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Was the subscription made with this key? The server can not send to it otherwise. */
export function usesKey(subscription: PushSubscription, publicKey: string): boolean {
  const used = subscription.options.applicationServerKey;
  if (!used) return true; // the browser does not say
  const [a, b] = [new Uint8Array(used), decodeKey(publicKey)];
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** Tell the server where to send. Repeated on every start, so it always has the current address and session. */
export function saveSubscription(token: string, subscription: PushSubscription): Promise<void> {
  return api("/api/push/", { token, method: "POST", body: subscription.toJSON() });
}

export async function subscribe(token: string, publicKey: string): Promise<void> {
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: decodeKey(publicKey),
  });
  try {
    await saveSubscription(token, subscription);
  } catch (err) {
    await subscription.unsubscribe(); // otherwise it looks as if it is on
    throw err;
  }
}

/** Stop on this device. The server is told if there is a token; logging out makes it forget by itself. */
export async function unsubscribe(token?: string): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  if (token) await api("/api/push/", { token, method: "DELETE", body: { endpoint: subscription.endpoint } });
  await subscription.unsubscribe();
}

/** Ask the server to send a notification here now. Throws with the reason if it could not. */
export async function sendTest(token: string): Promise<void> {
  const subscription = await currentSubscription();
  await api("/api/push/test/", { token, method: "POST", body: { endpoint: subscription?.endpoint ?? "" } });
}

const DECLINED_KEY = "push-declined";

/** The user has said no on this device, so do not ask again. Settings can still turn it on. */
export function hasDeclined(): boolean {
  try {
    return localStorage.getItem(DECLINED_KEY) !== null;
  } catch {
    return false;
  }
}

export function setDeclined(declined: boolean) {
  try {
    if (declined) localStorage.setItem(DECLINED_KEY, "1");
    else localStorage.removeItem(DECLINED_KEY);
  } catch {
    /* asked again next time */
  }
}
