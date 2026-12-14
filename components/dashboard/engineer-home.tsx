"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLanguage, useT } from "@/lib/i18n/provider";
import { priorityKey, statusKey } from "@/lib/i18n/task-keys";
import type { EngineerData, EngineerTask } from "@/lib/dashboard.engineer";
import { moveTask } from "@/app/(app)/tasks/actions";
import type { SharedLink } from "@/lib/shared-links";
import { DataCard } from "@/components/dashboard/head-home";
import Scanner from "@/components/scan/scanner";
import { IconCheck, IconFileText, IconPlus, IconQrcode, IconUsers } from "@tabler/icons-react";
import ActionCards from "@/components/dashboard/action-cards";
import Modal from "@/components/modal";
import type { ActionItem } from "@/lib/home-actions";

type ReportJob = { id: string; title: string; sub: string };

// Home screen for an engineer. Built for a phone in the field: the first
// screenful is "what do I have to do", and finishing a job is one tap on its
// row. Desktop just spreads it out.

const DOT: Record<string, string> = {
  stuck: "rgb(var(--tone-stuck))",
  in_progress: "rgb(var(--tone-warn))",
  pending_approval: "rgb(var(--tone-warn))",
  todo: "rgb(var(--tone-neutral))",
};

export default function EngineerHome({
  actions,
  reportJobs,
  greeting,
  today,
  data,
  links,
  canEditLinks,
}: {
  greeting: { hello: string; name: string };
  today: string;
  data: EngineerData;
  links: SharedLink[];
  canEditLinks: boolean;
  actions: ActionItem[];
  reportJobs: ReportJob[];
}) {
  const t = useT();
  const { lang } = useLanguage();
  const locale = lang === "tr" ? "tr-TR" : "en-GB";
  const date = new Date(`${today}T00:00:00Z`).toLocaleDateString(locale, {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  // A plain page, not a dashboard of cards: title, four shortcuts, then
  // sections that are just a grey heading over rows. Desktop puts the week
  // and the visits in a narrow column beside the work.
  return (
    <div className="mx-auto max-w-[1080px] pb-4 md:pt-4">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink">
            {greeting.hello}, {greeting.name}
          </h1>
          <p className="mt-1 text-[15px] text-ink-muted">{date}</p>
        </div>
        <Link href="/tasks?new=1" className="btn-primary hidden h-9 shrink-0 px-3.5 py-0 sm:inline-flex">
          <IconPlus className="h-4 w-4" stroke={2.4} />
          {t("dash.newTask")}
        </Link>
      </div>

      <div className="mt-6 lg:max-w-[640px]">
        <QuickActions reportJobs={reportJobs} />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-8">
          <ActionCards items={actions} />

          <section aria-labelledby="my-tasks">
            <div className="flex items-center justify-between">
              <h2 id="my-tasks" className="text-sm font-semibold text-ink-muted">
                {t("eng.myTasks")}
              </h2>
              <Link
                href="/tasks"
                className="-mr-2 flex min-h-[36px] items-center rounded-md px-2 text-[13px] font-medium text-ink-muted transition hover:bg-surface-soft hover:text-ink"
              >
                {t("eng.all")}
              </Link>
            </div>
            {data.tasks.length === 0 ? (
              <p className="py-4 text-sm text-ink-faint">{t("dash.noTasks")}</p>
            ) : (
              <div className="mt-1 divide-y divide-surface-border border-y border-surface-border">
                {data.tasks.map((task) => (
                  <TaskRow key={task.id} task={task} />
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-8">
          <ThisWeek data={data} />
          <NextVisits data={data} locale={locale} />
          <DataCard links={links} canEdit={canEditLinks} />
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------- This week ------------------------------- */

function ThisWeek({ data }: { data: EngineerData }) {
  const t = useT();
  const total = data.open + data.doneWeek;
  const pct = total ? Math.round((data.doneWeek / total) * 100) : 0;
  const rows = [
    { label: t("eng.openTasks"), n: data.open },
    { label: t("eng.doneThisWeek"), n: data.doneWeek },
    { label: t("eng.visitsToday"), n: data.visitsToday },
    { label: t(statusKey("stuck")), n: data.stuck, alert: data.stuck > 0 },
  ];
  return (
    <section aria-labelledby="this-week">
      <h2 id="this-week" className="text-sm font-semibold text-ink-muted">
        {t("eng.thisWeek")}
      </h2>
      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-soft"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={t("eng.weekClosed").replace("{n}", String(pct))}
      >
        <div className="h-full rounded-full bg-ink" style={{ width: `${pct}%` }} />
      </div>
      <p className="mb-2 mt-1.5 text-[13px] text-ink-muted">{t("eng.weekClosed").replace("{n}", String(pct))}</p>
      <dl className="divide-y divide-surface-border border-y border-surface-border">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between py-2 text-sm">
            <dt className="text-ink-muted">{r.label}</dt>
            <dd
              className="font-semibold tabular-nums text-ink"
              style={r.alert ? { color: "rgb(var(--tone-stuck-ink))" } : undefined}
            >
              {r.n}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/* -------------------------------- Task card ------------------------------- */

function TaskRow({ task }: { task: EngineerTask }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [outcome, setOutcome] = useState<"done" | "approval" | null>(null);
  const [error, setError] = useState(false);

  // No issued report yet: Done leads into the finish-job flow (report, sign,
  // close) instead of closing the job blind.
  const finish = () =>
    !task.reported
      ? router.push(`/tasks?task=${task.id}&report=finish`)
      : start(async () => {
      setError(false);
      const r = await moveTask(task.id, "done", task.position);
      if ("error" in r && r.error) return setError(true);
      setOutcome(r.task?.status === "pending_approval" ? "approval" : "done");
    });

  const hidden = outcome !== null;
  const meta = [
    t(statusKey(task.status)),
    task.parts > 0 ? `${task.parts} ${task.parts === 1 ? t("head.part") : t("head.parts")}` : "",
    t(priorityKey(task.priority)),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div
      className="grid transition-[grid-template-rows,opacity] duration-500 ease-out"
      style={{ gridTemplateRows: hidden ? "0fr" : "1fr", opacity: hidden ? 0 : 1 }}
    >
      <div className="overflow-hidden">
        <div className="flex items-center gap-3 py-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: DOT[task.status] }} />
          <Link href={`/tasks?task=${task.id}`} className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium text-ink">{task.title}</span>
            <span
              className="block truncate text-[13px] text-ink-muted"
              style={error ? { color: "rgb(var(--tone-stuck-ink))" } : task.status === "stuck" ? { color: "rgb(var(--tone-stuck-ink))" } : undefined}
            >
              {error ? t("eng.failed") : meta}
            </span>
          </Link>
          <button
            type="button"
            onClick={finish}
            disabled={pending}
            className="done-btn flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold transition active:scale-95 disabled:opacity-60"
          >
            {pending ? "…" : (
              <>
                <IconCheck className="h-4 w-4" stroke={2.2} />
                {t("eng.done")}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ Quick actions ----------------------------- */

// The four things done most in the field. Scan QR opens the camera right here
// and jumps to whatever the code points at (same behaviour as the search box).
function QuickActions({ reportJobs }: { reportJobs: ReportJob[] }) {
  const t = useT();
  const router = useRouter();
  const [scanning, setScanning] = useState(false);
  const [picking, setPicking] = useState(false);

  // New report: with one open job go straight to it, otherwise ask which.
  function newReport() {
    if (reportJobs.length === 1) router.push(`/tasks?task=${reportJobs[0].id}&report=new`);
    else setPicking(true);
  }

  function onScan(value: string) {
    setScanning(false);
    try {
      const url = new URL(value);
      router.push(url.pathname + url.search);
    } catch {
      router.push(`/customers?q=${encodeURIComponent(value)}`);
    }
  }

  // Four equal outlined tiles, icon over label.
  const tile =
    "flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-lg border border-surface-border bg-surface px-1 text-center text-xs font-medium text-ink transition hover:bg-surface-soft active:scale-[0.98]";
  const icon = "h-5 w-5 text-ink-muted";

  return (
    <>
      <nav aria-label={t("dash.quickActions")} className="grid grid-cols-4 gap-2">
        <button type="button" onClick={() => setScanning(true)} className={tile}>
          <IconQrcode className={icon} stroke={1.8} />
          {t("eng.scan")}
        </button>
        <button type="button" onClick={newReport} className={tile}>
          <IconFileText className={icon} stroke={1.8} />
          {t("act.newReport")}
        </button>
        <Link href="/tasks?new=1" className={tile}>
          <IconPlus className={icon} stroke={1.8} />
          {t("dash.newTask")}
        </Link>
        <Link href="/customers" className={tile}>
          <IconUsers className={icon} stroke={1.8} />
          {t("nav.customers")}
        </Link>
      </nav>
      {scanning && <Scanner onResult={onScan} onClose={() => setScanning(false)} />}
      {picking && (
        <Modal title={t("act.pickJob")} onClose={() => setPicking(false)}>
          {reportJobs.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-faint">{t("act.noOpenJobs")}</p>
          ) : (
            <div className="-mx-2 divide-y divide-surface-border">
              {reportJobs.map((j) => (
                <Link
                  key={j.id}
                  href={`/tasks?task=${j.id}&report=new`}
                  onClick={() => setPicking(false)}
                  className="flex min-h-[52px] flex-col justify-center rounded-xl px-2 py-2 transition hover:bg-surface-soft"
                >
                  <span className="truncate text-sm font-semibold text-ink">{j.title}</span>
                  {j.sub && <span className="truncate text-xs text-ink-muted">{j.sub}</span>}
                </Link>
              ))}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

/* ------------------------------ Next visits ------------------------------ */

function NextVisits({ data, locale }: { data: EngineerData; locale: string }) {
  const t = useT();
  return (
    <section aria-labelledby="next-visits">
      <h2 id="next-visits" className="text-sm font-semibold text-ink-muted">
        {t("eng.nextVisits")}
      </h2>
      {data.nextVisits.length === 0 ? (
        <p className="py-4 text-sm text-ink-faint">{t("dash.noUpcoming")}</p>
      ) : (
        <div className="mt-1">
          {data.nextVisits.map((v) => {
            const d = new Date(`${v.date}T00:00:00Z`);
            const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale, { timeZone: "UTC", ...o });
            return (
              <Link
                key={v.key}
                href={`/agreements/${v.agreement_id}/edit`}
                className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 transition hover:bg-surface-soft"
              >
                <span className="w-10 shrink-0 text-center leading-tight">
                  <b className="block text-lg font-semibold text-ink">{f({ day: "numeric" })}</b>
                  <span className="block text-xs text-ink-muted">{f({ month: "short" }).replace(".", "")}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-ink">{v.name}</span>
                  <span className="block truncate text-[13px] text-ink-muted">{v.sub}</span>
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
