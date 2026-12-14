"use client";

import Link from "next/link";
import ActionCards from "@/components/dashboard/action-cards";
import type { ActionItem } from "@/lib/home-actions";
import { useLanguage, useT } from "@/lib/i18n/provider";
import type { OrganizerData } from "@/lib/dashboard.organizer";
import type { SharedLink } from "@/lib/shared-links";
import { useInView } from "@/components/dashboard/motion";
import { Approvals, DataCard, HomeHeader, Overview, cap } from "@/components/dashboard/head-home";

// Home screen for the Organizer: the approvals queue first (approving deducts
// stock and unblocks engineers), then payments, visits, warranty and stock.
// Same look and motion as the Head screen; on a phone it stacks in this order.

const DONE = "rgb(var(--tone-done))";
const WARN = "rgb(var(--tone-warn))";
const STUCK = "rgb(var(--tone-stuck))";

export default function OrganizerHome({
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
  data: OrganizerData;
  links: SharedLink[];
  canEditLinks: boolean;
}) {
  const t = useT();
  const { lang } = useLanguage();
  const locale = lang === "tr" ? "tr-TR" : "en-GB";
  const money = (n: number) =>
    n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const first = data.overdue.money[0];

  // The approvals queue first (approving deducts stock and unblocks
  // engineers), then money, visits and stock; the numbers sit in a narrow
  // column on desktop, below the work on a phone.
  return (
    <div className="mx-auto max-w-[1080px] pb-4 md:pt-4">
      <HomeHeader greeting={greeting} today={today} locale={locale} action={{ href: "/agreements/new", label: t("dash.newAgreement") }} />

      <div className="mt-8 grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-8">
          <ActionCards items={actions} />
          <Approvals data={data} />
          <Collected data={data} money={money} locale={locale} />
          <Chase data={data} money={money} locale={locale} />
          <ComingUp data={data} locale={locale} />
          <Stock data={data} />
        </div>

        <aside className="flex min-w-0 flex-col gap-8">
          <Overview
            title={t("nav.agreements")}
            rows={[
              {
                label: t("org.overduePayments"),
                value: `${first?.symbol ?? "€"}${money(first?.amount ?? 0)}`,
                note: `${data.overdue.count} ${t("head.agreements")}`,
                alert: data.overdue.count > 0,
                href: "/agreements",
              },
              {
                label: t("org.visitsWeek"),
                value: data.visitsWeek.total,
                note: data.visitsWeek.late ? `${data.visitsWeek.late} ${t("org.late")}` : undefined,
                alert: data.visitsWeek.late > 0,
                href: "/agreements",
              },
              { label: t("dash.warrantyEnding"), value: data.warrantyEnding, note: t("org.within30"), href: "/agreements" },
            ]}
          />
          <Overview
            title={t("nav.parts")}
            rows={[
              { label: t("dash.lowStock"), value: data.lowStock.count, href: "/spare-parts" },
              { label: cap(t("org.outOfStock")), value: data.lowStock.out, alert: data.lowStock.out > 0, href: "/spare-parts" },
            ]}
          />
          <DataCard links={links} canEdit={canEditLinks} />
        </aside>
      </div>
    </div>
  );
}

/* --------------------------- Payments collected --------------------------- */

function Collected({
  data,
  money,
  locale,
}: {
  data: OrganizerData;
  money: (n: number) => string;
  locale: string;
}) {
  const t = useT();
  const [ref, seen] = useInView<HTMLDivElement>();
  const c = data.collected;
  const max = Math.max(1, ...c.months.map((m) => m.paid + m.due + m.overdue));
  const label = (key: string) =>
    new Date(`${key}-01T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", month: "short" });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink-muted">{t("org.collected")}</h2>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-[28px] font-semibold tabular-nums tracking-[-0.02em] text-ink">
              {c.symbol}
              {money(c.paid)}
            </span>
            {c.pct != null && (
              <span className="text-[13px] font-medium" style={{ color: "rgb(var(--tone-done-ink))" }}>
                {c.pct}% {t("org.paidShare")}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3.5 text-[13px] text-ink-muted">
          {[
            [t("org.paid"), DONE],
            [t("org.dueSoon"), WARN],
            [t("org.overdue"), STUCK],
          ].map(([name, color]) => (
            <span key={name} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ background: color }} />
              {name}
            </span>
          ))}
        </div>
      </div>

      <div ref={ref} className="flex h-[130px] items-end gap-2.5 sm:gap-4">
        {c.months.map((m, i) => {
          const parts = [
            { v: m.overdue, color: STUCK },
            { v: m.due, color: WARN },
            { v: m.paid, color: DONE },
          ];
          const isNow = i === c.months.length - 1;
          return (
            <div key={m.key} className="flex h-full min-w-0 flex-1 flex-col justify-end gap-1.5">
              <div className="flex flex-1 flex-col justify-end gap-[3px]">
                {parts.map(
                  (p, j) =>
                    p.v > 0 && (
                      <span
                        key={j}
                        className="block w-full origin-bottom rounded-[3px]"
                        title={money(p.v)}
                        style={{
                          height: `${(p.v / max) * 100}%`,
                          minHeight: 6,
                          background: p.color,
                          transform: seen ? "scaleY(1)" : "scaleY(0)",
                          transition: `transform 800ms cubic-bezier(.3,1.2,.4,1) ${i * 90 + j * 60}ms`,
                        }}
                      />
                    )
                )}
              </div>
              <span className={`text-center text-xs ${isNow ? "font-semibold text-ink" : "text-ink-muted"}`}>
                {label(m.key)}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ------------------------------- Low stock ------------------------------- */

function Stock({ data }: { data: OrganizerData }) {
  const t = useT();
  const [ref, seen] = useInView<HTMLDivElement>();
  return (
    <section>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-muted">{t("dash.lowStock")}</h2>
        <Link href="/spare-parts" className="-mr-2 flex min-h-[36px] items-center rounded-md px-2 text-[13px] font-medium text-ink-muted transition hover:bg-surface-soft hover:text-ink">
          {t("org.orderList")}
        </Link>
      </div>
      {data.lowStock.items.length === 0 ? (
        <p className="py-3 text-sm text-ink-faint">{t("dash.allStocked")}</p>
      ) : (
        <div ref={ref} className="mt-1 divide-y divide-surface-border border-y border-surface-border">
          {data.lowStock.items.map((p, i) => {
            const out = p.qty <= 0;
            const frac = Math.min(1, Math.max(0.04, p.qty / Math.max(1, p.min)));
            return (
              <Link
                key={p.id}
                href="/spare-parts"
                className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 transition hover:bg-surface-soft"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-ink">{p.name}</span>
                  <span className="block truncate text-[13px] text-ink-muted">{p.sub}</span>
                </span>
                <span className="hidden h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-surface-soft sm:block">
                  <span
                    className="block h-full origin-left rounded-full"
                    style={{
                      width: `${frac * 100}%`,
                      background: out ? STUCK : WARN,
                      transform: seen ? "scaleX(1)" : "scaleX(0)",
                      transition: `transform 900ms cubic-bezier(.4,0,.2,1) ${i * 100}ms`,
                    }}
                  />
                </span>
                <span
                  className="shrink-0 rounded px-2 py-0.5 text-xs font-medium"
                  style={{
                    background: out ? "rgb(var(--tone-stuck) / 0.12)" : "rgb(var(--tone-warn) / 0.16)",
                    color: out ? "rgb(var(--tone-stuck-ink))" : "rgb(var(--tone-warn-ink))",
                  }}
                >
                  {p.qty} {t("org.left")}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ------------------------------- Coming up ------------------------------- */

function DateChip({ iso, locale, late }: { iso: string; locale: string; late?: boolean }) {
  const d = new Date(`${iso}T00:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale, { timeZone: "UTC", ...o });
  const tone = late ? { color: "rgb(var(--tone-stuck-ink))" } : undefined;
  return (
    <span className="w-10 shrink-0 text-center leading-tight" style={tone}>
      <b className={`block text-lg font-semibold ${late ? "" : "text-ink"}`}>{f({ day: "numeric" })}</b>
      <span className={`block text-xs ${late ? "" : "text-ink-muted"}`}>{f({ month: "short" }).replace(".", "")}</span>
    </span>
  );
}

function ComingUp({ data, locale }: { data: OrganizerData; locale: string }) {
  const t = useT();
  return (
    <section>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-muted">{t("org.comingUp")}</h2>
        <Link href="/agreements" className="-mr-2 flex min-h-[36px] items-center rounded-md px-2 text-[13px] font-medium text-ink-muted transition hover:bg-surface-soft hover:text-ink">
          {t("org.all")}
        </Link>
      </div>
      {data.comingUp.length === 0 ? (
        <p className="py-3 text-sm text-ink-faint">{t("dash.noUpcoming")}</p>
      ) : (
        <div className="mt-1 divide-y divide-surface-border border-y border-surface-border">
        {data.comingUp.map((v) => (
          <Link
            key={v.key}
            href="/agreements"
            className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 transition hover:bg-surface-soft"
          >
            <DateChip iso={v.date} locale={locale} late={v.late} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium text-ink">{v.name}</span>
              <span
                className="block truncate text-[13px]"
                style={{ color: v.late ? "rgb(var(--tone-stuck-ink))" : "rgb(var(--ink-muted))" }}
              >
                {v.sub}
              </span>
            </span>
          </Link>
        ))}
        </div>
      )}
    </section>
  );
}

/* --------------------------- Payments to chase --------------------------- */

function Chase({
  data,
  money,
  locale,
}: {
  data: OrganizerData;
  money: (n: number) => string;
  locale: string;
}) {
  const t = useT();
  const short = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
    });
  return (
    <section>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-muted">{t("org.chase")}</h2>
        <Link href="/agreements" className="-mr-2 flex min-h-[36px] items-center rounded-md px-2 text-[13px] font-medium text-ink-muted transition hover:bg-surface-soft hover:text-ink">
          {t("org.all")}
        </Link>
      </div>
      {data.chase.length === 0 ? (
        <p className="py-3 text-sm text-ink-faint">{t("ag.noPayments")}</p>
      ) : (
        <div className="mt-1 divide-y divide-surface-border border-y border-surface-border">
        {data.chase.map((p) => {
          const late = p.overdueDays != null;
          return (
            <Link
              key={p.id}
              href={`/agreements/${p.id}/edit`}
              className="-mx-2 flex items-center gap-3 rounded-md px-2 py-2 transition hover:bg-surface-soft"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-ink">{p.name}</span>
                <span
                  className="block truncate text-[13px]"
                  style={{ color: late ? "rgb(var(--tone-stuck-ink))" : "rgb(var(--tone-warn-ink))" }}
                >
                  {late
                    ? `${t("ag.overdueFor")} ${p.overdueDays} ${t("head.days")}`
                    : p.due
                      ? `${t("ag.dueOn")} ${short(p.due)}`
                      : t("ag.noDueDate")}
                </span>
              </span>
              <b className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">
                {p.symbol}
                {money(p.amount)}
              </b>
            </Link>
          );
        })}
        </div>
      )}
    </section>
  );
}
