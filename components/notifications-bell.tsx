"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Modal from "@/components/modal";
import { useT } from "@/lib/i18n/provider";
import { stamp } from "@/components/reports/report-document";

type Notification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  task_id: string | null;
  read_at: string | null;
  created_at: string;
};

const POLL_MS = 60_000;

// The bell: what happened that you should know about (customers answering a
// service-report signature link, extra hours to approve or decided). Rows are written by database
// triggers; each person only ever sees their own.
export default function NotificationsBell({
  variant,
  label,
}: {
  variant: "icon" | "row";
  label?: string;
}) {
  const t = useT();
  const router = useRouter();
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("notifications")
      .select("id, kind, title, body, task_id, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(30);
    if (!error) setItems((data ?? []) as Notification[]);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const unread = items.filter((n) => !n.read_at).length;

  async function markRead(ids: string[]) {
    if (ids.length === 0) return;
    const now = new Date().toISOString();
    setItems((l) => l.map((n) => (ids.includes(n.id) ? { ...n, read_at: n.read_at ?? now } : n)));
    await createClient().from("notifications").update({ read_at: now }).in("id", ids);
  }

  function openItem(n: Notification) {
    markRead([n.id]);
    setOpen(false);
    if (n.kind.startsWith("overtime_")) router.push("/overtime");
    else if (n.task_id) router.push(`/tasks?task=${n.task_id}`);
  }

  const badge =
    unread > 0 ? (
      <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
        {unread > 9 ? "9+" : unread}
      </span>
    ) : null;

  return (
    <>
      {variant === "icon" ? (
        <button
          onClick={() => setOpen(true)}
          aria-label={t("notif.title")}
          className="card relative flex h-11 w-11 items-center justify-center rounded-[14px] text-ink"
        >
          <BellIcon className="h-5 w-5" />
          {badge}
        </button>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm text-ink transition hover:bg-surface-soft"
        >
          <span className="relative">
            <BellIcon className="h-5 w-5 shrink-0 text-ink-muted" />
            {badge}
          </span>
          {label && <span className="truncate">{label}</span>}
        </button>
      )}

      {open && (
        <Modal
          title={t("notif.title")}
          onClose={() => setOpen(false)}
          footer={
            unread > 0 ? (
              <button
                className="h-11 w-full rounded-[14px] bg-surface-soft text-sm font-semibold text-ink"
                onClick={() => markRead(items.filter((n) => !n.read_at).map((n) => n.id))}
              >
                {t("notif.markAll")}
              </button>
            ) : undefined
          }
        >
          <div className="flex flex-col gap-1.5 p-4">
            {items.length === 0 && <p className="py-6 text-center text-sm text-ink-faint">{t("notif.none")}</p>}
            {items.map((n) => (
              <button
                key={n.id}
                onClick={() => openItem(n)}
                className={`flex w-full gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:border-ink-faint ${
                  n.read_at ? "border-surface-border bg-surface" : "border-brand-500/40 bg-brand-50"
                }`}
              >
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                  style={{
                    background: n.read_at
                      ? "transparent"
                      : n.kind === "report_refused" || n.kind === "overtime_rejected"
                      ? "rgb(var(--tone-stuck))"
                      : n.kind === "overtime_new" || n.kind === "report_reopened"
                      ? "rgb(var(--tone-warn))"
                      : "rgb(var(--tone-done))",
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-ink">
                    {n.kind === "report_signed"
                      ? `${n.title} · ${t("notif.reportSigned")}`
                      : n.kind === "report_refused"
                      ? `${n.title} · ${t("notif.reportRefused")}`
                      : n.kind === "report_reopened"
                      ? `${n.title} · ${t("notif.reportReopened")}`
                      : n.kind === "overtime_new"
                      ? `${n.title} · ${t("notif.overtimeNew")}`
                      : n.kind === "overtime_approved"
                      ? `${t("notif.overtimeApproved")} · ${n.title}`
                      : n.kind === "overtime_rejected"
                      ? `${t("notif.overtimeRejected")} · ${n.title}`
                      : n.title}
                  </span>
                  <span className="block text-xs text-ink-muted">{n.body}</span>
                  <span className="block text-[11px] text-ink-faint" suppressHydrationWarning>
                    {stamp(n.created_at)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

function BellIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}
