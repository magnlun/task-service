import { currentSubscription } from "./push";
import type { GroupEvent, GroupInvitedMessage } from "./types";

/** What to say about each event: without a name (the change was not made through the app) and with one */
const ACTIONS: Record<GroupEvent["type"], { plain: string; by: (who: string) => string }> = {
  "group.task.created": { plain: "Ny uppgift", by: (who) => `${who} skapade en uppgift` },
  "group.task.updated": { plain: "Uppgift ändrad", by: (who) => `${who} ändrade en uppgift` },
  "group.task.deleted": { plain: "Uppgift borttagen", by: (who) => `${who} tog bort en uppgift` },
  "group.series.created": { plain: "Ny återkommande uppgift", by: (who) => `${who} skapade en återkommande uppgift` },
  "group.series.updated": { plain: "Återkommande uppgift ändrad", by: (who) => `${who} ändrade en återkommande uppgift` },
  "group.series.deleted": { plain: "Återkommande uppgift borttagen", by: (who) => `${who} tog bort en återkommande uppgift` },
  "group.deleted": { plain: "Gruppen togs bort", by: (who) => `${who} tog bort gruppen` },
  "group.updated": { plain: "Gruppen bytte namn", by: (who) => `${who} bytte namn på gruppen` },
};

export function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch((err) => console.error("sw", err));
  }
}

/** A click on a notification while the app is open: the service worker says which page to show */
export function onNotificationClick(open: (url: string) => void) {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (e: MessageEvent<{ type?: string; url?: string } | null>) => {
    if (e.data?.type === "open" && e.data.url) open(e.data.url);
  });
  navigator.serviceWorker.startMessages();
}

export function permissionState(): string {
  return "Notification" in window ? Notification.permission : "stöds inte";
}

// Must be called from a user action, such as a button click
export async function askPermission(): Promise<string> {
  if ("Notification" in window && Notification.permission === "default") {
    await Notification.requestPermission();
  }
  return permissionState();
}

/** For what the server also sends as web push: shown here only if this device does not get that. */
async function showUnlessPushed(title: string, body: string): Promise<string> {
  if (await currentSubscription().catch(() => null)) return `notis kommer som push: ${title}`;
  return showNotification(title, body);
}

/** Returns a short description of what happened, for the log. */
export async function showNotification(title: string, body: string): Promise<string> {
  if (!("Notification" in window)) return "notis: webbläsaren saknar stöd";
  if (Notification.permission !== "granted") {
    return `notis: behörighet är "${Notification.permission}"`;
  }
  try {
    const options = { body, icon: "/icon-192.png", badge: "/icon-192.png" };
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, options);
    } else {
      new Notification(title, options);
    }
    return `notis skickad till systemet: ${title}`;
  } catch (err) {
    return `notis misslyckades: ${String(err)}`;
  }
}

export function notifyGroupEvent(msg: GroupEvent): Promise<string> {
  const { data, actor } = msg.payload;
  const action = ACTIONS[msg.type];
  return showUnlessPushed(actor ? action.by(actor) : action.plain, "title" in data ? data.title : "");
}

export function notifyInvited(msg: GroupInvitedMessage): Promise<string> {
  const { invitedBy, name } = msg.payload;
  return showUnlessPushed(invitedBy ? `${invitedBy} bjöd in dig` : "Du har bjudits in", name);
}
