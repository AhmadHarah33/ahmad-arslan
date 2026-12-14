"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLanguage, useT } from "@/lib/i18n/provider";
import { toast, toastErr } from "@/lib/toast";
import { formatDate } from "@/lib/dates";
import { formatAmount } from "@/lib/money";
import { sendReminder, setVisitDone } from "@/app/(app)/agreements/actions";
import RowActions from "@/components/agreements/row-actions";
import {
  chipsByDate,
  dashStats,
  displayStatus,
  monthGrid,
  paymentItems,
  shiftMonth,
  urgentItems,
  type CalendarChip,
  type ChipKind,
  type DashAgreement,
  type DashVisit,
  type DisplayStatus,
  type PlanFilter,
  type UrgentItem,
  type WarrantyEvent,
} from "@/lib/agreements.dashboard";
import type { AgreementPlan } from "@/lib/types";
import { compareNames } from "@/lib/sort";

const SYMBOL: Record<string, string> = { TRY: "₺", EUR: "€", USD: "$" };
const money = (n: number, currency: string) =>
  `${SYMBOL[currency] ?? ""}${formatAmount(n)}${SYMBOL[currency] ? "" : ` ${currency}`}`;

const DOT: Record<ChipKind | "late", string> = {
  periodic: "bg-[rgb(var(--tone-progress))]",
  annual: "bg-[rgb(var(--tone-purple))]",
  "warranty-ends": "bg-[rgb(var(--tone-orange))]",
  late: "bg-[rgb(var(--tone-stuck))]",
};
const CHIP_TONE: Record<ChipKind, string> = {
  periodic: "--tone-progress",
  annual: "--tone-purple",
  "warranty-ends": "--tone-orange",
};
const STATUS_TONE: Record<DisplayStatus, string> = {
  draft: "--tone-neutral",
  active: "--tone-done",
  ended: "--tone-neutral",
  expiring: "--tone-orange",
  overdue: "--tone-stuck",
  unpaid: "--tone-stuck",
};
// Flat tinted label, the same as the status pills everywhere else.
const tint = (v: string) => ({ background: `rgb(var(${v}) / 0.16)`, color: `rgb(var(${v}-ink))` });
const PILL = "inline-block whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium";
const HEADING = "text-sm font-semibold text-ink-muted";

const chipDot = (c: CalendarChip) => DOT[c.state === "late" ? "late" : c.kind];

export default function AgreementsDashboard({
  today,
  agreements,
  visits,
  warranties,
}: {
  today: string;
  agreements: DashAgreement[];
  visits: DashVisit[];
  warranties: WarrantyEvent[];
}) {
  const t = useT();
  const { lang } = useLanguage();
  const router = useRouter();

  const [filter, setFilter] = useState<PlanFilter>("all");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [attnTab, setAttnTab] = useState<"urgent" | "pay">("urgent");
  const [reminding, setReminding] = useState<string | null>(null);
  const [details, setDetails] = useState(false);

  const stats = useMemo(
    () => dashStats(agreements, visits, warranties, today),
    [agreements, visits, warranties, today]
  );
  const chips = useMemo(
    () => chipsByDate(agreements, visits, warranties, filter, today),
    [agreements, visits, warranties, filter, today]
  );
  const urgent = useMemo(
    () => urgentItems(agreements, visits, warranties, today),
    [agreements, visits, warranties, today]
  );
  const payments = useMemo(() => paymentItems(agreements, today), [agreements, today]);
  const grid = useMemo(() => monthGrid(month), [month]);

  // Split by brand (first machine's brand, no brand last); a stable sort keeps
  // the existing order inside each brand.
  const brandOf = (a: (typeof agreements)[number]) => a.brands[0] ?? "";
  const visible = agreements
    .filter((a) => filter === "all" || a.plan === filter)
    .sort((a, b) => compareNames(brandOf(a) || "￿", brandOf(b) || "￿"));
  const counts: Record<PlanFilter, number> = {
    all: agreements.filter((a) => a.status === "active").length,
    periodic: stats.byPlan.periodic,
    annual: stats.byPlan.annual,
    warranty: stats.byPlan.warranty,
  };

  // Locale-aware labels. Dates are built and formatted in UTC so they never
  // shift a day with the viewer's timezone.
  const fmt = (opts: Intl.DateTimeFormatOptions, iso: string) =>
    new Intl.DateTimeFormat(lang, { ...opts, timeZone: "UTC" }).format(
      new Date(`${iso}T00:00:00Z`)
    );
  const monthTitle = fmt({ month: "long", year: "numeric" }, `${month}-01`);
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    fmt({ weekday: "short" }, `2024-01-0${i + 1}`)
  );
  const planName = (p: AgreementPlan) => t(`ag.type.${p}` as const);

  async function remind(id: string, kind: "payment" | "renewal" | "visit") {
    const key = `${id}-${kind}`;
    if (reminding) return;
    setReminding(key);
    try {
      const res = await sendReminder(id, kind);
      if (res.error) toastErr(res.error);
      else {
        toast(t("ag.reminderAdded"), "success");
        router.refresh();
      }
    } catch (e) {
      toastErr(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setReminding(null);
    }
  }

  const sel = chips.get(selected) ?? [];
  const tabs: PlanFilter[] = ["all", "periodic", "annual", ...(counts.warranty ? (["warranty"] as const) : [])];

  const warrantyNames = stats.warrantyEnding.names;
  const warrantyText =
    warrantyNames.length === 0
      ? "—"
      : warrantyNames.slice(0, 2).join(" · ") +
        (warrantyNames.length > 2 ? ` +${warrantyNames.length - 2}` : "");
  const paymentTotal = stats.payments.totals.length
    ? stats.payments.totals.map((x) => money(x.amount, x.currency)).join(" + ")
    : money(0, "TRY");
  const planSplit = [
    stats.byPlan.periodic && `${stats.byPlan.periodic} ${planName("periodic")}`,
    stats.byPlan.annual && `${stats.byPlan.annual} ${planName("annual")}`,
    stats.byPlan.warranty && `${stats.byPlan.warranty} ${planName("warranty")}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div>
      {/* Header */}
      <div className="min-w-0">
        <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink md:text-4xl">
          {t("ag.title")}
        </h1>
        <p className="mt-1 text-[15px] text-ink-muted">{t("ag.subtitle")}</p>
      </div>

      {/* Toolbar: plan tabs and the blue New */}
      <div className="mt-4 flex items-center gap-1 border-b border-surface-border pb-2">
        <div role="tablist" aria-label={t("ag.title")} className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto">
          {tabs.map((f) => {
            const on = filter === f;
            return (
              <button
                key={f}
                role="tab"
                aria-selected={on}
                onClick={() => setFilter(f)}
                className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] transition ${
                  on ? "bg-surface-soft font-semibold text-ink" : "font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
                }`}
              >
                {t(`ag.tab.${f}` as const)}
                <span className="font-normal text-ink-faint">{counts[f]}</span>
              </button>
            );
          })}
        </div>
        <span className="flex-1" />
        <Link href="/agreements/new" className="btn-primary ml-1 h-8 shrink-0 gap-1.5 px-3 py-0">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          {t("tasks.new")}
        </Link>
      </div>

      {/* The four numbers as small tiles: label (may wrap), number, one short
          note. "Show details" opens the full lists the tiles leave out. */}
      <div className="mt-4 grid grid-cols-2 gap-2 md:max-w-[760px] md:grid-cols-4">
        {[
          { label: t("ag.stat.active"), value: String(stats.active), note: planSplit, tone: "" },
          {
            label: `${t("ag.stat.visitsIn")} ${fmt({ month: "long" }, `${stats.month}-01`)}`,
            value: String(stats.visits.done + stats.visits.late + stats.visits.planned),
            note: stats.visits.late > 0 ? `${stats.visits.late} ${t("ag.overdue")}` : `${stats.visits.done} ${t("ag.done")}`,
            tone: stats.visits.late > 0 ? "stuck" : "",
          },
          { label: t("ag.stat.warranty"), value: String(stats.warrantyEnding.count), note: "", tone: "" },
          {
            label: t("ag.stat.payments"),
            value: paymentTotal,
            note: stats.payments.overdue > 0 ? `${stats.payments.overdue} ${t("ag.overdue")}` : "",
            tone: stats.payments.overdue > 0 ? "stuck" : "",
          },
        ].map((r) => (
          <div key={r.label} className="flex flex-col rounded-lg bg-surface-soft px-3.5 py-3">
            <span className="text-[13px] leading-snug text-ink-muted">{r.label}</span>
            <span className="mt-1 break-words text-2xl font-bold tabular-nums tracking-[-0.01em] text-ink">{r.value}</span>
            {r.note && (
              <span
                className="text-xs font-medium"
                style={{ color: r.tone ? `rgb(var(--tone-${r.tone}-ink))` : "rgb(var(--ink-muted))" }}
              >
                {r.note}
              </span>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setDetails((v) => !v)}
        aria-expanded={details}
        className="mt-1.5 flex h-9 items-center gap-1.5 px-0.5 text-sm font-medium text-brand-600"
      >
        {details ? t("ag.hideDetails") : t("ag.showDetails")}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`h-4 w-4 transition-transform ${details ? "rotate-180" : ""}`} aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {details && (
        <dl className="divide-y divide-surface-border border-y border-surface-border md:max-w-[760px]">
          {[
            [t("ag.stat.active"), planSplit.replaceAll(" · ", ", ") || "—"],
            [
              `${t("ag.stat.visitsIn")} ${fmt({ month: "long" }, `${stats.month}-01`)}`,
              `${stats.visits.done} ${t("ag.done")}, ${stats.visits.late} ${t("ag.overdue")}, ${stats.visits.planned} ${t("ag.planned")}`,
            ],
            [t("ag.stat.warranty"), warrantyNames.join(", ") || "—"],
            [
              t("ag.stat.payments"),
              `${paymentTotal}${stats.payments.overdue > 0 ? `, ${stats.payments.overdue} ${t("ag.overdue")}` : ""}`,
            ],
          ].map(([label, text]) => (
            <div key={label} className="py-2.5 text-sm">
              <dt className="text-[13px] text-ink-muted">{label}</dt>
              <dd className="mt-0.5 leading-relaxed text-ink">{text}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* Calendar */}
      <section className="mt-8" aria-label={t("ag.title")}>
        <div className="mb-3 flex items-center gap-1.5 sm:gap-2">
          <h2 className="mr-auto min-w-0 truncate text-lg font-semibold capitalize text-ink">{monthTitle}</h2>
          <button
            className="btn-ghost h-8 shrink-0 px-3 py-0 text-[13px]"
            onClick={() => {
              setMonth(today.slice(0, 7));
              setSelected(today);
            }}
          >
            {t("ag.today")}
          </button>
          <button
            className="icon-btn h-9 w-9 shrink-0 text-lg"
            aria-label={t("ag.prevMonth")}
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
          >
            ‹
          </button>
          <button
            className="icon-btn h-9 w-9 shrink-0 text-lg"
            aria-label={t("ag.nextMonth")}
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
          >
            ›
          </button>
        </div>

        <div key={month} className="animate-pop grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-surface-border bg-surface-border">
          {weekdays.map((w) => (
            <div
              key={w}
              className="bg-surface px-2 py-1.5 text-center text-xs text-ink-muted"
            >
              {w}
            </div>
          ))}
          {grid.map((cell) => {
            const list = chips.get(cell.date) ?? [];
            const isToday = cell.date === today;
            const isSel = cell.date === selected;
            const day = Number(cell.date.slice(8));
            return (
              <button
                key={cell.date}
                onClick={() => setSelected(cell.date)}
                aria-label={`${fmt({ day: "numeric", month: "long" }, cell.date)}, ${list.length}`}
                className={`flex min-h-[56px] flex-col items-stretch gap-1 p-1.5 text-left transition md:min-h-[104px] ${
                  cell.inMonth ? "bg-surface" : "bg-surface-soft"
                } ${isSel ? "ring-2 ring-inset ring-brand-600" : ""} hover:bg-surface-soft`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center self-start rounded-full text-xs font-medium ${
                    isToday
                      ? "bg-brand-600 font-semibold text-white"
                      : cell.inMonth
                        ? "text-ink"
                        : "text-ink-faint"
                  }`}
                >
                  {day}
                </span>

                {/* md+: named chips · phones: dots (the agenda below has the names) */}
                <span className="hidden flex-col gap-0.5 md:flex">
                  {list.slice(0, 3).map((c) => (
                    <Link
                      key={c.key}
                      href={`/agreements/${c.agreement_id}/edit`}
                      onClick={(e) => e.stopPropagation()}
                      title={c.name}
                      style={tint(c.state === "late" ? "--tone-stuck" : CHIP_TONE[c.kind])}
                      className={`flex items-center gap-1.5 truncate rounded px-1.5 py-0.5 text-[11px] font-medium ${
                        c.state === "done" ? "line-through opacity-60" : ""
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${chipDot(c)}`} />
                      <span className="truncate">{c.name}</span>
                    </Link>
                  ))}
                  {list.length > 3 && (
                    <span className="px-1.5 text-[11px] text-ink-muted">+{list.length - 3}</span>
                  )}
                </span>
                <span className="flex flex-wrap gap-0.5 md:hidden">
                  {list.slice(0, 4).map((c) => (
                    <span key={c.key} className={`h-1.5 w-1.5 rounded-full ${chipDot(c)}`} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
          <Legend dot={DOT.periodic} label={planName("periodic")} />
          <Legend dot={DOT.annual} label={planName("annual")} />
          <Legend dot={DOT["warranty-ends"]} label={t("ag.legend.warrantyEnds")} />
          <Legend dot={DOT.late} label={t("ag.legend.overdue")} />
        </div>
      </section>

      {/* Selected day (phones; the chips carry this on wider screens) */}
      <section className="mt-6 md:hidden" aria-label={formatDate(selected)}>
        <h2 className="mb-1 text-sm font-semibold capitalize text-ink-muted">
          {fmt({ weekday: "long", day: "numeric", month: "long" }, selected)}
        </h2>
        {sel.length === 0 ? (
          <p className="text-sm text-ink-muted">{t("ag.noEventsDay")}</p>
        ) : (
          <ul className="divide-y divide-surface-border">
            {sel.map((c) => (
              <li key={c.key}>
                <Link
                  href={`/agreements/${c.agreement_id}/edit`}
                  className="flex items-center gap-3 py-2.5"
                >
                  <span className={`h-2 w-2 shrink-0 rounded-full ${chipDot(c)}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-ink">{c.name}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {[c.machine, c.who].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className={PILL} style={tint(c.state === "late" ? "--tone-stuck" : CHIP_TONE[c.kind])}>
                    {c.kind === "warranty-ends"
                      ? t("ag.legend.warrantyEnds")
                      : c.state === "late"
                        ? t("ag.legend.overdue")
                        : planName(c.kind)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 lg:grid-cols-2">
        {/* Needs attention */}
        <section className="order-1 lg:order-2">
          <div className="mb-1 flex gap-1 overflow-x-auto border-b border-surface-border" role="tablist">
            <AttnTab
              on={attnTab === "urgent"}
              onClick={() => setAttnTab("urgent")}
              label={t("ag.attn.urgent")}
              badge={String(urgent.length)}
            />
            <AttnTab
              on={attnTab === "pay"}
              onClick={() => setAttnTab("pay")}
              label={t("ag.attn.payments")}
              badge={paymentTotal}
            />
          </div>

          {attnTab === "urgent" ? (
            urgent.length === 0 ? (
              <p className="py-3 text-sm text-ink-muted">{t("ag.nothingUrgent")}</p>
            ) : (
              <ul className="divide-y divide-surface-border">
                {urgent.map((u) => (
                  <UrgentRow
                    key={u.key}
                    item={u}
                    planName={planName}
                    busy={reminding}
                    onRemind={remind}
                  />
                ))}
              </ul>
            )
          ) : payments.length === 0 ? (
            <p className="py-3 text-sm text-ink-muted">{t("ag.noPayments")}</p>
          ) : (
            <ul className="divide-y divide-surface-border">
              {payments.map((p) => {
                const key = `${p.agreement_id}-payment`;
                return (
                  <li key={p.agreement_id} className="flex items-center gap-3 py-2.5">
                    <Link href={`/agreements/${p.agreement_id}/edit`} className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-ink">{p.name}</span>
                      <span
                        className={`block truncate text-xs ${p.overdueDays != null ? "text-[rgb(var(--tone-stuck-ink))]" : "text-ink-muted"}`}
                      >
                        {p.overdueDays != null
                          ? `${t("ag.overdueFor")} ${p.overdueDays} ${t("ag.daysLeft")}`
                          : p.due
                            ? `${t("ag.dueOn")} ${formatDate(p.due)}`
                            : t("ag.noDueDate")}{" "}
                        · {planName(p.plan)}
                      </span>
                    </Link>
                    <span className="text-right">
                      <span
                        className={`${PILL} tabular-nums`}
                        style={tint(p.overdueDays != null ? "--tone-stuck" : "--tone-neutral")}
                      >
                        {money(p.amount, p.currency)}
                      </span>
                      <button
                        className="mt-1 text-xs font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
                        disabled={reminding !== null}
                        onClick={() => remind(p.agreement_id, "payment")}
                      >
                        {reminding === key ? "…" : t("ag.sendReminder")}
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Customers with agreement */}
        <section className="order-2 lg:order-1">
          <h2 className={`mb-1 flex items-baseline gap-2 ${HEADING}`}>
            {t("ag.customersWith")}
            <span className="font-normal text-ink-faint">
              {visible.length}
            </span>
            <Link
              href="/agreements/customers"
              className="ml-auto text-[13px] font-medium text-ink-muted hover:text-ink"
            >
              {t("ag.viewAll")}
            </Link>
          </h2>
          {visible.length === 0 ? (
            <p className="py-3 text-sm text-ink-muted">{t("ag.noAgreementsFilter")}</p>
          ) : (
            <ul className="divide-y divide-surface-border">
              {visible.map((a, i) => {
                const st = displayStatus(a);
                const newGroup = i === 0 || brandOf(visible[i - 1]) !== brandOf(a);
                return (
                  <Fragment key={a.id}>
                  {newGroup && (
                    <li className="border-none pb-1 pt-4 text-[13px] font-semibold text-ink first:pt-1">
                      {brandOf(a) || t("customers.noBrand")}
                      <span className="ml-2 font-normal text-ink-faint">
                        {visible.filter((x) => brandOf(x) === brandOf(a)).length}
                      </span>
                    </li>
                  )}
                  <li className="flex items-start gap-1">
                    <Link
                      href={`/agreements/${a.id}/edit`}
                      className="flex min-w-0 flex-1 items-start gap-3 py-3 hover:opacity-80"
                    >
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-xs font-semibold"
                        style={tint(`--tone-${TILE_TONES[hashName(a.customer_name) % TILE_TONES.length]}`)}
                      >
                        {initials(a.customer_name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium leading-snug text-ink">
                          {a.customer_name}
                        </span>
                        <span className="mt-0.5 block text-[13px] text-ink-muted">
                          {planName(a.plan)}
                          {a.includes_warranty && a.plan !== "warranty" ? ` ${t("ag.plusWarranty")}` : ""}
                          {", "}
                          {a.next_visit ? formatDate(a.next_visit) : formatDate(a.end_date)}
                          {a.machine_labels[0] ? `, ${a.machine_labels[0]}` : ""}
                        </span>
                        <span className={`mt-1.5 inline-block ${PILL}`} style={tint(STATUS_TONE[st])}>
                          {t(`ag.status.${st}` as const)}
                        </span>
                      </span>
                    </Link>
                    <span className="pt-1.5">
                      <RowActions id={a.id} menu name={a.customer_name} />
                    </span>
                  </li>
                  </Fragment>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

// A soft colour per customer for the initials tile, the same every time.
const TILE_TONES = ["progress", "done", "purple", "orange", "yellow"];
function hashName(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

function Legend({ dot, label }: { dot: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

function AttnTab({
  on,
  onClick,
  label,
  badge,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  badge: string;
}) {
  return (
    <button
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={`-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition ${
        on ? "border-ink font-semibold text-ink" : "border-transparent text-ink-muted hover:text-ink"
      }`}
    >
      {label}
      <span className="text-[13px] font-normal tabular-nums text-ink-faint">
        {badge}
      </span>
    </button>
  );
}

function UrgentRow({
  item,
  planName,
  busy,
  onRemind,
}: {
  item: UrgentItem;
  planName: (p: AgreementPlan) => string;
  busy: string | null;
  onRemind: (id: string, kind: "payment" | "renewal" | "visit") => void;
}) {
  const t = useT();
  const router = useRouter();
  const [marking, setMarking] = useState(false);
  async function markDone() {
    if (!item.visit_id || marking) return;
    setMarking(true);
    try {
      const res = await setVisitDone(item.visit_id, true);
      if (res.error) toastErr(res.error);
      else {
        toast(t("ag.visitUpdated"), "success");
        router.refresh();
      }
    } catch (e) {
      toastErr(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setMarking(false);
    }
  }
  const sub =
    item.kind === "visit-late"
      ? `${item.plan ? planName(item.plan) : ""} ${t("ag.attn.visitLate")} ${formatDate(item.date)}`
      : item.kind === "warranty-ends"
        ? `${t("ag.attn.warrantyEnds")} ${formatDate(item.date)}`
        : `${t("ag.attn.agreementEnds")} ${formatDate(item.date)} · ${t("ag.attn.notRenewed")}`;
  const tag =
    item.kind === "visit-late"
      ? `${item.days} ${t("ag.daysLate")}`
      : `${item.days} ${t("ag.daysLeft")}`;
  const remindKind =
    item.kind === "visit-late" ? "visit" : item.kind === "agreement-ends" ? "renewal" : null;
  const key = `${item.agreement_id}-${remindKind}`;

  return (
    <li className="flex items-center gap-3 py-2.5">
      <Link href={`/agreements/${item.agreement_id}/edit`} className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">{item.name}</span>
        <span
          className={`block truncate text-xs ${item.red ? "text-[rgb(var(--tone-stuck-ink))]" : "text-ink-muted"}`}
        >
          {sub.trim()}
        </span>
      </Link>
      <span className="text-right">
        <span className={PILL} style={tint(item.red ? "--tone-stuck" : "--tone-orange")}>
          {tag}
        </span>
        {item.kind === "visit-late" && item.visit_id && (
          <button
            className="mt-1 block w-full text-right text-xs font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
            disabled={marking}
            onClick={markDone}
          >
            {marking ? "…" : t("ag.markDone")}
          </button>
        )}
        {remindKind && (
          <button
            className="mt-1 text-xs font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
            disabled={busy !== null}
            onClick={() => onRemind(item.agreement_id, remindKind)}
          >
            {busy === key ? "…" : t("ag.sendReminder")}
          </button>
        )}
      </span>
    </li>
  );
}
