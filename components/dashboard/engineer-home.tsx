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
import { IconCheck, IconChevronRight, IconFileText, IconPlus, IconQrcode, IconUsers } from "@tabler/icons-react";
import ActionCards, { WaitingRows } from "@/components/dashboard/action-cards";
import Modal from "@/components/modal";
import type { ActionItem } from "@/lib/home-actions";

type ReportJob = { id: string; title: string; sub: string };

// Home screen for an engineer. Built for a phone in the field: the first
// screenful is "what do I have to do", and finishing a job is one tap on its
// row. Desktop just spreads it out.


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

  // One job up top (the one being worked on), then short "waiting" lines, then
  // the rest of my tasks. The in-progress jobs are left out of the waiting
  // lines and the task list so nothing shows twice.
  const working = data.tasks.filter((x) => x.status === "in_progress");
  const current = working[0];
  const linked = working[1];
  const others = data.tasks.filter((x) => x.id !== current?.id && x.id !== linked?.id).slice(0, 3);
  const waiting = actions.filter((a) => !a.key.startsWith("go-"));
  const total = data.open + data.doneWeek;
  const pct = total ? Math.round((data.doneWeek / total) * 100) : 0;
  const next = data.nextVisits[0];

  return (
    <div className="mx-auto max-w-[1080px] pb-4 md:pt-4">
      <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink">
        {greeting.hello}, {greeting.name}
      </h1>
      <p className="mt-1 text-[15px] text-ink-muted">{date}</p>

      <div className="mt-4 lg:max-w-[520px]">
        <QuickActions reportJobs={reportJobs} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-8">
          {current && (
            <div>
              <NowCard task={current} />
              {working.length > 1 && (
                <Link
                  href={`/tasks?task=${working[1].id}`}
                  className="mt-2.5 flex items-center gap-1 text-[13px] text-ink-muted hover:text-ink"
                >
                  {t("eng.moreInProgress").replace("{n}", String(working.length - 1))}: {working[1].title}
                  <IconChevronRight className="h-3.5 w-3.5 shrink-0" stroke={2} />
                </Link>
              )}
            </div>
          )}

          {waiting.length === 0 && !current ? (
            <ActionCards items={[]} />
          ) : (
            <WaitingRows items={waiting} title={t("eng.waiting")} />
          )}

          <section aria-labelledby="my-tasks">
            <div className="flex items-baseline gap-1.5">
              <h2 id="my-tasks" className="text-sm font-semibold text-ink-muted">
                {t("eng.myTasks")}
              </h2>
              <span className="text-sm text-ink-faint">{data.tasksTotal}</span>
              <Link href="/tasks" className="ml-auto text-[13px] font-medium text-ink-muted hover:text-ink">
                {t("eng.all")}
              </Link>
            </div>
            {others.length === 0 ? (
              <p className="py-3 text-sm text-ink-faint">{t("dash.noTasks")}</p>
            ) : (
              <div className="mt-2.5 flex flex-col gap-2">
                {others.map((task) => (
                  <TaskCard key={task.id} task={task} />
                ))}
                {data.tasksTotal > others.length + (current ? 1 : 0) + (linked ? 1 : 0) && (
                  <Link href="/tasks" className="px-0.5 py-1 text-sm text-ink-muted hover:text-ink">
                    {t("eng.showAll").replace("{n}", String(data.tasksTotal))}
                  </Link>
                )}
              </div>
            )}
          </section>
        </div>

        <aside className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby="this-week">
            <h2 id="this-week" className="text-sm font-semibold text-ink-muted">
              {t("eng.thisWeek")}
            </h2>
            <p className="mt-2.5 text-[15px]">
              <span className="font-semibold text-ink">
                {t("eng.weekLine").replace("{done}", String(data.doneWeek)).replace("{total}", String(total))}
              </span>{" "}
              <span style={data.stuck ? { color: "rgb(var(--tone-stuck-ink))" } : undefined} className={data.stuck ? "" : "text-ink-muted"}>
                {data.stuck ? t("eng.stuckN").replace("{n}", String(data.stuck)) : t("eng.nothingStuck")}
              </span>
            </p>
            <div
              className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-soft"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={t("eng.weekClosed").replace("{n}", String(pct))}
            >
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${pct}%` }} />
            </div>
          </section>

          <section aria-labelledby="next-visit">
            <div className="flex items-baseline">
              <h2 id="next-visit" className="text-sm font-semibold text-ink-muted">
                {t("eng.nextVisit")}
              </h2>
              <Link href="/agreements" className="ml-auto text-[13px] font-medium text-ink-muted hover:text-ink">
                {t("eng.allVisits")}
              </Link>
            </div>
            {next ? (
              <Link href={`/agreements/${next.agreement_id}/edit`} className="mt-2.5 flex items-baseline gap-3.5">
                <span className="w-[52px] shrink-0 text-[15px] font-semibold text-ink">
                  {new Date(`${next.date}T00:00:00Z`)
                    .toLocaleDateString(locale, { timeZone: "UTC", day: "numeric", month: "short" })
                    .replace(".", "")}
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium text-ink">{next.name}</span>
                  {next.sub && <span className="block text-[13px] text-ink-muted">{next.sub.replace(" · ", ", ")}</span>}
                </span>
              </Link>
            ) : (
              <p className="py-2 text-sm text-ink-faint">{t("dash.noUpcoming")}</p>
            )}
          </section>

          <DataCard links={links} canEdit={canEditLinks} />
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------- Finishing ------------------------------- */

// Done on a job: with no issued report yet it leads into the finish-job flow
// (report, sign, close) instead of closing the job blind.
function useFinish(task: EngineerTask) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [outcome, setOutcome] = useState<"done" | "approval" | null>(null);
  const [error, setError] = useState(false);
  const finish = () =>
    !task.reported
      ? router.push(`/tasks?task=${task.id}&report=finish`)
      : start(async () => {
          setError(false);
          const r = await moveTask(task.id, "done", task.position);
          if ("error" in r && r.error) return setError(true);
          setOutcome(r.task?.status === "pending_approval" ? "approval" : "done");
        });
  return { finish, pending, hidden: outcome !== null, error };
}

const PILL = "rounded px-2 py-0.5 text-xs font-medium";
const STATUS_TONE: Record<string, string> = {
  stuck: "stuck",
  in_progress: "yellow",
  pending_approval: "progress",
  todo: "neutral",
};
const tint = (tone: string) => ({ background: `rgb(var(--tone-${tone}) / 0.16)`, color: `rgb(var(--tone-${tone}-ink))` });

/* ----------------------------- Working on now ----------------------------- */

function NowCard({ task }: { task: EngineerTask }) {
  const t = useT();
  const { finish, pending, hidden, error } = useFinish(task);
  if (hidden) return null;
  const sub = [task.customer, task.mates?.length ? t("eng.withMates").replace("{names}", task.mates.join(", ")) : ""]
    .filter(Boolean)
    .join(". ");
  return (
    <section aria-labelledby="working-on" className="rounded-lg border border-surface-border bg-surface p-4 shadow-sm">
      <p id="working-on" className="flex items-center gap-2 text-[13px] font-medium text-ink-muted">
        <span className={PILL} style={tint("yellow")}>
          {t(statusKey("in_progress"))}
        </span>
        {t("eng.workingOn")}
      </p>
      <Link
        href={`/tasks?task=${task.id}`}
        className="mt-2.5 block text-xl font-semibold leading-snug tracking-[-0.01em] text-ink"
      >
        {task.title}
      </Link>
      {(sub || error) && (
        <p
          className="mt-1.5 text-sm leading-relaxed text-ink-muted"
          style={error ? { color: "rgb(var(--tone-stuck-ink))" } : undefined}
        >
          {error ? t("eng.failed") : sub}
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link href={`/tasks?task=${task.id}`} className="btn-primary h-10 justify-center py-0">
          {t("act.verb.continue")}
        </Link>
        <button
          type="button"
          onClick={finish}
          disabled={pending}
          className="btn-ghost h-10 justify-center gap-1.5 py-0 disabled:opacity-60"
          style={{ color: "rgb(var(--tone-done-ink))" }}
        >
          {pending ? "…" : (
            <>
              <IconCheck className="h-4 w-4" stroke={2.2} />
              {t("eng.done")}
            </>
          )}
        </button>
      </div>
    </section>
  );
}

/* -------------------------------- Task card ------------------------------- */

function TaskCard({ task }: { task: EngineerTask }) {
  const t = useT();
  const { finish, pending, hidden, error } = useFinish(task);
  return (
    <div
      className="grid transition-[grid-template-rows,opacity] duration-500 ease-out"
      style={{ gridTemplateRows: hidden ? "0fr" : "1fr", opacity: hidden ? 0 : 1 }}
    >
      <div className="overflow-hidden">
        <div className="rounded-lg border border-surface-border bg-surface px-3.5 py-3 shadow-sm">
          <Link href={`/tasks?task=${task.id}`} className="block text-[15px] font-medium leading-snug text-ink">
            {task.title}
          </Link>
          {error && (
            <p className="mt-1 text-[13px]" style={{ color: "rgb(var(--tone-stuck-ink))" }}>
              {t("eng.failed")}
            </p>
          )}
          <div className="mt-2.5 flex items-center gap-1.5">
            <span className={PILL} style={tint(STATUS_TONE[task.status] ?? "neutral")}>
              {t(statusKey(task.status))}
            </span>
            {task.priority === "high" && (
              <span className={PILL} style={tint("stuck")}>
                {t(priorityKey("high"))}
              </span>
            )}
            <span className="flex-1" />
            <button
              type="button"
              onClick={finish}
              disabled={pending}
              className="-mr-1.5 flex h-8 items-center gap-1 rounded-md px-1.5 text-[13px] font-semibold transition hover:bg-surface-soft disabled:opacity-60"
              style={{ color: "rgb(var(--tone-done-ink))" }}
            >
              {pending ? "…" : (
                <>
                  <IconCheck className="h-[15px] w-[15px]" stroke={2.2} />
                  {t("eng.done")}
                </>
              )}
            </button>
          </div>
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

  // Four plain icon buttons with a label under each, no boxes.
  const tile =
    "flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-lg px-1 text-center text-xs font-medium text-ink-muted transition hover:bg-surface-soft active:bg-surface-soft";
  const icon = "h-[21px] w-[21px] text-ink";

  return (
    <>
      <nav aria-label={t("dash.quickActions")} className="-mx-1.5 grid grid-cols-4">
        <button type="button" onClick={() => setScanning(true)} className={tile}>
          <IconQrcode className={icon} stroke={1.7} />
          {t("eng.scan")}
        </button>
        <button type="button" onClick={newReport} className={tile}>
          <IconFileText className={icon} stroke={1.7} />
          {t("act.newReport")}
        </button>
        <Link href="/tasks?new=1" className={tile}>
          <IconPlus className={icon} stroke={1.7} />
          {t("dash.newTask")}
        </Link>
        <Link href="/customers" className={tile}>
          <IconUsers className={icon} stroke={1.7} />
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
