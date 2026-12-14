"use client";

import { useState } from "react";
import Link from "next/link";
import ActionCards from "@/components/dashboard/action-cards";
import type { ActionItem } from "@/lib/home-actions";
import { useLanguage, useT } from "@/lib/i18n/provider";
import { statusKey } from "@/lib/i18n/task-keys";
import type { HeadData } from "@/lib/dashboard.head";
import { useInView } from "@/components/dashboard/motion";
import SharedLinksCard from "@/components/dashboard/shared-links-card";
import type { SharedLink } from "@/lib/shared-links";

// Home screen for the Head of engineers: one big picture of the workload,
// four things that need a decision, who is free, and the approvals queue.
// Status colours follow the task tones: done green, active amber, stuck red.

const DONE = "rgb(var(--tone-done))";
const ACTIVE = "rgb(var(--tone-warn))";
const TODO = "rgb(var(--tone-neutral))";
const STUCK = "rgb(var(--tone-stuck))";

export const cap = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

export const CARD = "rounded-lg border border-surface-border bg-surface";

// One labelled number in a right-hand summary list; the whole row opens the
// list behind it.
export type OverviewRow = {
  label: string;
  value: React.ReactNode;
  href: string;
  note?: React.ReactNode;
  alert?: boolean;
};

export function Overview({ title, rows }: { title: string; rows: OverviewRow[] }) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-ink-muted">{title}</h2>
      <dl className="mt-2 divide-y divide-surface-border border-y border-surface-border">
        {rows.map((r) => (
          <Link
            key={r.label}
            href={r.href}
            className="-mx-2 flex items-baseline justify-between gap-3 rounded-md px-2 py-2 text-sm transition hover:bg-surface-soft"
          >
            <dt className="min-w-0 truncate text-ink-muted">{r.label}</dt>
            <dd className="shrink-0 text-right">
              <span
                className="font-semibold tabular-nums text-ink"
                style={r.alert ? { color: "rgb(var(--tone-stuck-ink))" } : undefined}
              >
                {r.value}
              </span>
              {r.note && <span className="ml-1.5 text-[13px] text-ink-muted">{r.note}</span>}
            </dd>
          </Link>
        ))}
      </dl>
    </section>
  );
}

// The plain page header every home shares: greeting, date, one blue action.
export function HomeHeader({
  greeting,
  today,
  locale,
  action,
}: {
  greeting: { hello: string; name: string };
  today: string;
  locale: string;
  action: { href: string; label: string };
}) {
  const date = new Date(`${today}T00:00:00Z`).toLocaleDateString(locale, {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink">
          {greeting.hello}, {greeting.name}
        </h1>
        <p className="mt-1 text-[15px] text-ink-muted">{date}</p>
      </div>
      <Link href={action.href} className="btn-primary h-9 shrink-0 gap-1.5 px-3.5 py-0">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" className="h-4 w-4" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        <span className="hidden sm:inline">{action.label}</span>
        <span className="sm:hidden">{action.label.split(" ")[0]}</span>
      </Link>
    </div>
  );
}

export default function HeadHome({
  actions,
  greeting,
  today,
  data,
  links,
  canEditLinks,
}: {
  actions: ActionItem[];
  greeting: { hello: string; name: string };
  today: string;
  data: HeadData;
  links: SharedLink[];
  canEditLinks: boolean;
}) {
  const t = useT();
  const { lang } = useLanguage();
  const locale = lang === "tr" ? "tr-TR" : "en-GB";
  const first = data.overdue.money[0];
  const money = first
    ? `${first.symbol}${first.amount.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "€0";

  // Same plain page as the engineer's: the work on the left, the numbers in a
  // narrow column on the right.
  return (
    <div className="mx-auto max-w-[1080px] pb-4 md:pt-4">
      <HomeHeader greeting={greeting} today={today} locale={locale} action={{ href: "/tasks?new=1", label: t("dash.newTask") }} />

      <div className="mt-8 grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-8">
          <ActionCards items={actions} />
          <Approvals data={data} />
          <Chart data={data} today={today} locale={locale} />
          <Heatmap data={data} locale={locale} />
        </div>

        <aside className="flex min-w-0 flex-col gap-8">
          <Overview
            title={t("nav.tasks")}
            rows={[
              { label: t("head.openTasks"), value: data.open, note: `${data.doneWeek} ${t("dash.closedWeek")}`, href: "/tasks" },
              { label: t(statusKey("todo")), value: data.byStatus.todo, href: "/tasks" },
              { label: t(statusKey("in_progress")), value: data.byStatus.in_progress, href: "/tasks" },
              { label: t(statusKey("pending_approval")), value: data.byStatus.pending_approval, href: "/tasks" },
              {
                label: t(statusKey("stuck")),
                value: data.stuck.count,
                note: data.stuck.count ? `${t("head.oldest")} ${data.stuck.oldestDays} ${t("head.days")}` : undefined,
                alert: data.stuck.count > 0,
                href: "/tasks?filter=stuck",
              },
              { label: t("head.unassigned"), value: data.unassigned, href: "/tasks?filter=unassigned" },
            ]}
          />
          <Overview
            title={t("nav.agreements")}
            rows={[
              {
                label: t("head.overduePayments"),
                value: money,
                note: `${data.overdue.count} ${t("head.agreements")}`,
                alert: data.overdue.count > 0,
                href: "/agreements",
              },
              { label: cap(t("head.lateVisits")), value: data.lateVisits, alert: data.lateVisits > 0, href: "/agreements" },
            ]}
          />
          <DataCard links={links} canEdit={canEditLinks} />
        </aside>
      </div>
    </div>
  );
}

/* ------------------------- Tasks closed per day ------------------------- */

function smoothPath(pts: [number, number][]) {
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2;
    d += ` C${mx} ${y0} ${mx} ${y1} ${x1} ${y1}`;
  }
  return d;
}

function Chart({ data, today, locale }: { data: HeadData; today: string; locale: string }) {
  const t = useT();
  const series = data.closedPerDay;
  const peak = series.reduce((m, p, i) => (p.n > series[m].n ? i : m), 0);
  const [hover, setHover] = useState<number | null>(null);
  const sel = hover ?? peak;

  const W = 520;
  const H = 140;
  const max = Math.max(4, ...series.map((p) => p.n)) * 1.2;
  const pts: [number, number][] = series.map((p, i) => [
    (i * W) / (series.length - 1),
    H - 12 - (p.n / max) * (H - 36),
  ]);
  const line = smoothPath(pts);
  const selPt = pts[sel];
  const day = (iso: string, o: Intl.DateTimeFormatOptions) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", ...o });

  return (
    <section aria-labelledby="closed-per-day">
      <h2 id="closed-per-day" className="flex items-baseline gap-2 text-sm font-semibold text-ink-muted">
        {t("head.closedPerDay")}
        <span className="font-normal text-ink-faint">
          {data.doneWeek} {t("dash.closedWeek")}
        </span>
      </h2>
      <div className="relative mt-3 h-[150px]">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[120px] w-full overflow-visible" role="img" aria-label={t("head.closedPerDay")}>
          <path d={`M0 ${H}H${W}`} stroke="rgb(var(--surface-border))" vectorEffect="non-scaling-stroke" />
          <path d={line} fill="none" stroke="rgb(var(--brand-600))" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="absolute inset-x-0 top-0 flex h-[120px]">
          {series.map((p, i) => (
            <button
              key={p.date}
              type="button"
              aria-label={`${day(p.date, { weekday: "short" })}: ${p.n}`}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => setHover(i)}
              className="flex-1 cursor-pointer focus:outline-none"
            />
          ))}
        </div>
        <div
          className="pointer-events-none absolute"
          style={{ left: `${(selPt[0] / W) * 100}%`, top: `${(selPt[1] / H) * 120}px`, transition: "left 250ms ease, top 250ms ease" }}
        >
          <span className="absolute block h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-brand-600 bg-surface" />
          <span
            className={`absolute -translate-y-[calc(100%+10px)] whitespace-nowrap ${
              sel === 0 ? "-translate-x-2" : sel === series.length - 1 ? "-translate-x-[calc(100%-8px)]" : "-translate-x-1/2"
            }`}
          >
          <span className="block rounded-md border border-surface-border bg-surface px-2 py-1 text-xs text-ink shadow-sm">
            {day(series[sel].date, { weekday: "short" })}: <b className="font-semibold">{series[sel].n}</b> {t("head.closed")}
          </span>
          </span>
        </div>
        <div className="flex justify-between pt-2 text-xs text-ink-muted">
          {series.map((p) => (
            <span key={p.date} className={p.date === today ? "font-semibold text-ink" : ""}>
              {p.date === today ? t("head.today") : day(p.date, { weekday: "short" })}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------ Shared drives ------------------------------ */

// Shared by all three home screens. The list lives in the database; people who
// may edit shared data can add and remove links (see shared-links-card.tsx).
export function DataCard({ links, canEdit }: { links: SharedLink[]; canEdit: boolean }) {
  return <SharedLinksCard links={links} canEdit={canEdit} />;
}

/* -------------------------------- Heatmap -------------------------------- */

function Heatmap({ data, locale }: { data: HeadData; locale: string }) {
  const t = useT();
  const [ref, seen] = useInView<HTMLDivElement>();
  const { days, people } = data.load;
  const max = Math.max(4, ...people.flatMap((p) => p.cells));
  const alpha = (n: number) => (n === 0 ? 0 : 0.18 + 0.82 * (n / max));
  const weekday = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", weekday: "short" });

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-ink-muted">{t("head.teamLoad")}</h2>
      {people.length === 0 ? (
        <p className="py-2 text-sm text-ink-faint">{t("head.noPeople")}</p>
      ) : (
        <div ref={ref} className="overflow-x-auto">
          <div
            className="grid min-w-[300px] items-center gap-1.5 text-xs text-ink-muted"
            style={{ gridTemplateColumns: "72px repeat(7, minmax(0, 1fr))" }}
          >
            <span />
            {days.map((d) => (
              <span key={d} className="text-center">
                {weekday(d)}
              </span>
            ))}
            {people.map((p, r) => (
              <Row key={p.id} name={p.name} cells={p.cells} r={r} seen={seen} alpha={alpha} />
            ))}
          </div>
        </div>
      )}
      <div className="mt-auto flex items-center justify-end gap-2 text-xs text-ink-muted">
        {t("head.free")}
        {[0, 0.25, 0.6, 1].map((a) => (
          <span
            key={a}
            className="h-3 w-3 rounded-[3px]"
            style={{ background: a ? `rgb(var(--tone-warn) / ${a})` : "rgb(var(--surface-soft))" }}
          />
        ))}
        {t("head.busy")}
      </div>
    </section>
  );
}

function Row({
  name,
  cells,
  r,
  seen,
  alpha,
}: {
  name: string;
  cells: number[];
  r: number;
  seen: boolean;
  alpha: (n: number) => number;
}) {
  return (
    <>
      <span className="truncate text-[13px] font-medium text-ink">{name}</span>
      {cells.map((n, c) => (
        <span
          key={c}
          title={String(n)}
          className="flex h-[30px] items-center justify-center rounded-md text-[11px] font-semibold text-ink/70"
          style={{
            background: n ? `rgb(var(--tone-warn) / ${alpha(n)})` : "rgb(var(--surface-soft))",
            opacity: seen ? 1 : 0,
            transform: seen ? "none" : "scale(0.6)",
            transition: `opacity 450ms ease ${r * 70 + c * 40}ms, transform 450ms cubic-bezier(.3,1.4,.5,1) ${r * 70 + c * 40}ms`,
          }}
        >
          {n || ""}
        </span>
      ))}
    </>
  );
}

/* ------------------------------- Approvals ------------------------------- */

export function Approvals({
  data,
}: {
  data: { approvalsTotal: number; approvals: { id: string; title: string; people: string; parts: number }[] };
}) {
  const t = useT();
  return (
    <section aria-labelledby="approvals">
      <h2 id="approvals" className="flex items-baseline gap-2 text-sm font-semibold text-ink-muted">
        {t("head.waitingApproval")}
        {data.approvalsTotal > 0 && <span className="font-normal text-ink-faint">{data.approvalsTotal}</span>}
      </h2>
      {data.approvals.length === 0 ? (
        <p className="py-3 text-sm text-ink-faint">{t("head.allClear")}</p>
      ) : (
        <div className="mt-1 divide-y divide-surface-border border-y border-surface-border">
          {data.approvals.map((a) => (
            <div key={a.id} className="flex items-center gap-3 py-2">
              <Link href={`/tasks?task=${a.id}`} className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-ink">{a.title}</span>
                <span className="block truncate text-[13px] text-ink-muted">
                  {[a.people, a.parts > 0 ? `${a.parts} ${a.parts === 1 ? t("head.part") : t("head.parts")}` : ""]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </Link>
              <Link href={`/tasks?task=${a.id}`} className="btn-ghost h-9 shrink-0 px-3 py-0 text-[13px]">
                {t("head.review")}
              </Link>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
