// Added to the PWA service worker by next-pwa (customWorkerSrc "worker").
// Shows phone notifications sent by the server and opens the right page when
// one is tapped. Kept plain so it needs no extra type libraries.

/* eslint-disable @typescript-eslint/no-explicit-any */
const sw = self as any;

sw.addEventListener("push", (event: any) => {
  let data: { title?: string; body?: string; url?: string; tag?: string; badge?: number } = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : "" };
  }
  const work: Promise<unknown>[] = [
    sw.registration.showNotification(data.title || "Mars Technical", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag,
      data: { url: data.url || "/" },
    }),
  ];
  // The number on the app icon: unread notifications.
  if (typeof data.badge === "number" && sw.navigator && "setAppBadge" in sw.navigator) {
    work.push(data.badge > 0 ? sw.navigator.setAppBadge(data.badge) : sw.navigator.clearAppBadge());
  }
  event.waitUntil(Promise.all(work).catch(() => undefined));
});

sw.addEventListener("notificationclick", (event: any) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", sw.location.origin).href;
  event.waitUntil(
    sw.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list: any[]) => {
      // Reuse an open window of the app if there is one.
      for (const c of list) {
        if (c.url.startsWith(sw.location.origin) && "focus" in c) {
          c.navigate(url);
          return c.focus();
        }
      }
      return sw.clients.openWindow(url);
    })
  );
});

export {};
