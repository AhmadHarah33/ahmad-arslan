"use client";

import { savePushSubscription, removePushSubscription } from "@/app/(app)/settings/push-actions";

// Phone notifications, browser side. "unsupported" covers old browsers and an
// iPhone where the app is not added to the Home Screen (iOS only allows push
// for installed web apps).
export type PushState = "unsupported" | "ios-install" | "denied" | "off" | "on";

function isIos() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}
function isInstalled() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true
  );
}

function keyBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// The app's service worker (none in development). Waits briefly for it on a
// first visit, when it may still be installing.
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const now = await navigator.serviceWorker.getRegistration();
  if (now) return now;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 3000)),
  ]);
}

export async function pushState(): Promise<PushState> {
  if (typeof window === "undefined") return "unsupported";
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) return isIos() && !isInstalled() ? "ios-install" : "unsupported";
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await registration();
  if (!reg) return "unsupported";
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

// Ask, subscribe and tell the server. Must run from a tap (browsers refuse
// the permission prompt otherwise).
export async function turnPushOn(lang: string): Promise<PushState | { error: string }> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  if (!reg) return { error: "Service worker not ready. Reload the app and try again." };
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!),
    });
  }
  const json = sub.toJSON();
  const res = await savePushSubscription({
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh ?? "",
    auth: json.keys?.auth ?? "",
    lang,
    userAgent: navigator.userAgent,
  });
  if ("error" in res && res.error) return { error: res.error };
  return "on";
}

export async function turnPushOff(): Promise<PushState> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await removePushSubscription(sub.endpoint);
    await sub.unsubscribe().catch(() => undefined);
  }
  return "off";
}

// Keep the server's copy fresh (language changes, a renewed subscription,
// another person signing in on this phone). Quietly does nothing if off.
export async function refreshPush(lang: string) {
  try {
    if ((await pushState()) === "on") await turnPushOn(lang);
  } catch {
    /* ignore */
  }
}

// Clear the number on the app icon (when the bell is opened).
export function setIconBadge(n: number) {
  const nav = navigator as any;
  if (!nav.setAppBadge) return;
  (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge()).catch(() => undefined);
}
