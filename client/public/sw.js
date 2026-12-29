// Minimal service worker: makes the app installable and shows notifications.
// It deliberately caches nothing, so you never get a stale version of the app.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// A fetch handler is required by some browsers for installability
self.addEventListener("fetch", () => {});

// A message from the server (server/realtime/webpush.py). It must always show something: iOS ends the
// subscription of an app that does not.
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    /* shown without details */
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "Uppgifter", {
      body: message.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: message.url },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      if (windows.length === 0) return self.clients.openWindow(url || "/");
      if (url) windows[0].postMessage({ type: "open", url }); // the app goes there without reloading
      return windows[0].focus();
    })
  );
});
