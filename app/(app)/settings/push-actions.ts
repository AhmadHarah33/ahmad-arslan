"use server";

import { getProfile } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { flushPush, sendTestPush } from "@/lib/push.server";

// Phone notifications: remember this phone for the signed-in person, forget
// it, or send a test. Written with the service role after checking who is
// signed in, so a phone that changes hands moves to its new owner.

export async function savePushSubscription(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: string;
  userAgent: string;
}) {
  const profile = await getProfile();
  if (!profile) return { error: "Not signed in" };
  if (!/^https:\/\//.test(input.endpoint) || !input.p256dh || !input.auth) return { error: "Bad subscription" };
  const admin = createAdminClient();
  const { error } = await admin.from("push_subscriptions").upsert(
    {
      profile_id: profile.id,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      lang: input.lang === "en" ? "en" : "tr",
      user_agent: input.userAgent.slice(0, 300),
    },
    { onConflict: "endpoint" }
  );
  if (error) return { error: error.message };
  return { ok: true as const };
}

export async function removePushSubscription(endpoint: string) {
  const profile = await getProfile();
  if (!profile) return { error: "Not signed in" };
  const admin = createAdminClient();
  const { error } = await admin.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("profile_id", profile.id);
  if (error) return { error: error.message };
  return { ok: true as const };
}

export async function testPush() {
  const profile = await getProfile();
  if (!profile) return { error: "Not signed in" };
  const n = await sendTestPush(profile.id);
  // Also deliver anything that is still waiting.
  await flushPush();
  return { ok: true as const, sent: n };
}
