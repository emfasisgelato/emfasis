// Service worker: push ειδοποιήσεις
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// Οι διευθύνσεις από τον server είναι της μορφής "/#/invoice/12" — τις λύνουμε ως προς τον φάκελο της εφαρμογής
const resolve = (u) => new URL(String(u || "").replace(/^\//, ""), self.registration.scope).href;

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: "Τιμολόγια", body: event.data?.text() }; }
  const title = data.title || "Νέο τιμολόγιο";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "",
    icon: resolve("icon-192.png"),
    badge: resolve("icon-192.png"),
    data: { url: resolve(data.url) },
    tag: data.url || undefined,
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || self.registration.scope;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if ("focus" in c) { await c.focus(); if (c.navigate) await c.navigate(url); return; }
    }
    await self.clients.openWindow(url);
  })());
});
