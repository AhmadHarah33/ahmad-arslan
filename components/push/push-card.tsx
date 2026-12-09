"use client";

import { useEffect, useState } from "react";
import { IconBell, IconBellOff, IconDeviceMobile } from "@tabler/icons-react";
import { useLanguage } from "@/lib/i18n/provider";
import { pushState, turnPushOff, turnPushOn, type PushState } from "@/lib/push-client";
import { testPush } from "@/app/(app)/settings/push-actions";
import { CARD } from "@/components/dashboard/head-home";
import { toast, toastErr } from "@/lib/toast";

// Settings: phone notifications on/off for this phone, plus a test.
export default function PushCard() {
  const { lang, t } = useLanguage();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pushState().then(setState);
  }, []);

  async function on() {
    setBusy(true);
    try {
      const r = await turnPushOn(lang);
      if (typeof r === "string") setState(r);
      else toastErr(r.error);
    } catch (e: any) {
      toastErr(e?.message ?? String(e));
    }
    setBusy(false);
  }
  async function off() {
    setBusy(true);
    setState(await turnPushOff());
    setBusy(false);
  }
  async function test() {
    setBusy(true);
    const r = await testPush();
    setBusy(false);
    if ("error" in r && r.error) toastErr(r.error);
    else toast(t("push.testSent"));
  }

  const hint =
    state === "ios-install"
      ? t("push.iosInstall")
      : state === "denied"
        ? t("push.denied")
        : state === "unsupported"
          ? t("push.unsupported")
          : state === "on"
            ? t("push.onText")
            : t("push.offText");

  return (
    <section className={`${CARD} p-5 sm:p-7`}>
      <div className="flex items-start gap-3">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
          style={{
            background: state === "on" ? "rgb(var(--tone-done) / 0.15)" : "rgb(var(--tone-neutral) / 0.15)",
            color: state === "on" ? "rgb(var(--tone-done-ink))" : "rgb(var(--tone-neutral-ink))",
          }}
          aria-hidden
        >
          {state === "on" ? <IconBell className="h-5 w-5" /> : state === "ios-install" ? <IconDeviceMobile className="h-5 w-5" /> : <IconBellOff className="h-5 w-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-semibold text-ink">{t("push.title")}</h2>
          <p className="mt-1 text-sm text-ink-muted">{state === null ? "…" : hint}</p>
        </div>
      </div>
      {(state === "on" || state === "off") && (
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {state === "on" ? (
            <>
              <button type="button" className="btn-ghost" onClick={off} disabled={busy}>
                {t("push.turnOff")}
              </button>
              <button type="button" className="btn-primary" onClick={test} disabled={busy}>
                {t("push.test")}
              </button>
            </>
          ) : (
            <button type="button" className="btn-primary" onClick={on} disabled={busy}>
              {busy ? "…" : t("push.turnOn")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
