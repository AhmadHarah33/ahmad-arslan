import webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { DICTIONARIES, type Language } from "@/lib/i18n/dictionary";
import { notificationHeading, notificationUrl } from "@/lib/notification-text";

// Sends bell notifications to people's phones (Web Push). The database pings
// /api/push/flush after any notification is written; flushPush() claims every
// unsent one and delivers it to each phone that person turned push on for.

type Sub = { id: string; profile_id: string; endpoint: string; p256dh: string; auth: string; lang: string };
type Note = { id: string; recipient_id: string; kind: string; title: string; body: string; task_id: string | null };

let configured = false;
export function pushConfigured(): boolean {
  if (configured) return true;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.NEXT_PUBLIC_SITE_URL || "https://www.marsmeddenterp.site", pub, priv);
  configured = true;
  return true;
}

function tFor(lang: string) {
  const d = DICTIONARIES[(lang in DICTIONARIES ? lang : "tr") as Language];
  return (key: Parameters<typeof notificationHeading>[1] extends (k: infer K) => string ? K : never) =>
    d[key] ?? DICTIONARIES.en[key] ?? key;
}

// Send one payload to one phone. A phone that has unsubscribed (404/410) is
// forgotten; other failures are left for next time.
async function deliver(sub: Sub, payload: object): Promise<"ok" | "gone" | "failed"> {
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: 60 * 60 * 24, urgency: "high" }
    );
    return "ok";
  } catch (e: any) {
    const code = e?.statusCode;
    return code === 404 || code === 410 ? "gone" : "failed";
  }
}

export async function flushPush(): Promise<{ sent: number; notes: number }> {
  if (!pushConfigured()) return { sent: 0, notes: 0 };
  const admin = createAdminClient();
  let sent = 0;
  let total = 0;
  // A few rounds in case notifications keep arriving while we send.
  for (let round = 0; round < 5; round++) {
    const { data: notes, error } = await admin.rpc("claim_push_batch", { p_limit: 50 });
    if (error || !notes || notes.length === 0) break;
    total += notes.length;
    const people = Array.from(new Set((notes as Note[]).map((n) => n.recipient_id)));
    const [{ data: subs }, { data: unreadRows }] = await Promise.all([
      admin.from("push_subscriptions").select("id, profile_id, endpoint, p256dh, auth, lang").in("profile_id", people),
      admin.from("notifications").select("recipient_id").in("recipient_id", people).is("read_at", null),
    ]);
    const unread = new Map<string, number>();
    for (const r of unreadRows ?? []) unread.set(r.recipient_id, (unread.get(r.recipient_id) ?? 0) + 1);

    const gone: string[] = [];
    const ok: string[] = [];
    await Promise.all(
      (notes as Note[]).flatMap((n) =>
        ((subs ?? []) as Sub[])
          .filter((s) => s.profile_id === n.recipient_id)
          .map(async (s) => {
            const t = tFor(s.lang);
            const res = await deliver(s, {
              title: notificationHeading(n, t),
              body: n.body || "",
              url: notificationUrl(n),
              tag: n.id,
              badge: unread.get(n.recipient_id) ?? 0,
            });
            if (res === "ok") {
              sent++;
              ok.push(s.id);
            } else if (res === "gone") gone.push(s.id);
          })
      )
    );
    if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
    if (ok.length)
      await admin.from("push_subscriptions").update({ last_ok_at: new Date().toISOString() }).in("id", Array.from(new Set(ok)));
    if (notes.length < 50) break;
  }
  return { sent, notes: total };
}

// "Send me a test" from Settings: straight to this person's phones.
export async function sendTestPush(profileId: string): Promise<number> {
  if (!pushConfigured()) return 0;
  const admin = createAdminClient();
  const { data: subs } = await admin
    .from("push_subscriptions")
    .select("id, profile_id, endpoint, p256dh, auth, lang")
    .eq("profile_id", profileId);
  let n = 0;
  const gone: string[] = [];
  for (const s of (subs ?? []) as Sub[]) {
    const t = tFor(s.lang);
    const res = await deliver(s, { title: t("push.testTitle"), body: t("push.testBody"), url: "/", tag: "test" });
    if (res === "ok") n++;
    else if (res === "gone") gone.push(s.id);
  }
  if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
  return n;
}
