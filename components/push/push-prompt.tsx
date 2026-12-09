"use client";

import { useEffect, useState } from "react";
import { IconBell, IconX } from "@tabler/icons-react";
import { useLanguage } from "@/lib/i18n/provider";
import { pushState, refreshPush, turnPushOn } from "@/lib/push-client";
import { toastErr } from "@/lib/toast";

const DISMISSED = "push.promptDismissed";

// Home: a one-line "turn on notifications" bar until this phone has push on
// (or the person says not now). Also keeps an existing subscription fresh.
export default function PushPrompt() {
  const { lang, t } = useLanguage();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pushState().then((s) => {
      if (s === "on") refreshPush(lang);
      let dismissed = false;
      try {
        dismissed = localStorage.getItem(DISMISSED) === "1";
      } catch {
        /* ignore */
      }
      setShow(s === "off" && !dismissed);
    });
  }, [lang]);

  if (!show) return null;

  async function on() {
    setBusy(true);
    try {
      const r = await turnPushOn(lang);
      if (typeof r !== "string") toastErr(r.error);
      else if (r !== "off") setShow(false);
    } catch (e: any) {
      toastErr(e?.message ?? String(e));
    }
    setBusy(false);
  }
  function later() {
    try {
      localStorage.setItem(DISMISSED, "1");
    } catch {
      /* ignore */
    }
    setShow(false);
  }

  return (
    <div className="flex items-center gap-3 rounded-2xl bg-brand-600 px-4 py-3 text-white shadow-sm">
      <IconBell className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1 text-sm leading-snug">{t("push.promptText")}</p>
      <button
        type="button"
        onClick={on}
        disabled={busy}
        className="shrink-0 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-800 transition active:scale-95"
      >
        {busy ? "…" : t("push.turnOn")}
      </button>
      <button type="button" onClick={later} aria-label={t("push.later")} className="-mr-1 shrink-0 rounded-full p-1 opacity-80 hover:opacity-100">
        <IconX className="h-4 w-4" />
      </button>
    </div>
  );
}
