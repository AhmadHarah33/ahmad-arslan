"use client";

import Link from "next/link";
import { IconChevronRight, IconCircleCheck } from "@tabler/icons-react";
import { useT } from "@/lib/i18n/provider";
import type { ActionItem, ActionTone } from "@/lib/home-actions";

// Same card look as the dashboards (kept here to avoid an import cycle).
const CARD = "rounded-[28px] dark-card border border-surface-border bg-surface shadow-card";

// Dot = the item's status colour; pill = its count, tinted the same.
const TONE: Record<ActionTone, { dot: string; bg: string; fg: string }> = {
  progress: { dot: "rgb(var(--tone-yellow))", bg: "rgb(var(--tone-yellow) / 0.16)", fg: "rgb(var(--tone-yellow-ink))" },
  warn: { dot: "rgb(var(--tone-orange))", bg: "rgb(var(--tone-orange) / 0.16)", fg: "rgb(var(--tone-orange-ink))" },
  stuck: { dot: "rgb(var(--tone-stuck))", bg: "rgb(var(--tone-stuck) / 0.14)", fg: "rgb(var(--tone-stuck-ink))" },
  done: { dot: "rgb(var(--tone-done))", bg: "rgb(var(--tone-done) / 0.14)", fg: "rgb(var(--tone-done-ink))" },
  neutral: { dot: "rgb(var(--tone-neutral))", bg: "rgb(var(--tone-neutral) / 0.14)", fg: "rgb(var(--tone-neutral-ink))" },
};

// "Needs you now": one card, one row per thing waiting, each row opening
// exactly that job, report or list. Nothing waiting → one calm "all clear".
export default function ActionCards({ items }: { items: ActionItem[] }) {
  const t = useT();

  if (items.length === 0) {
    return (
      <div className={`${CARD} flex items-center gap-3 rounded-3xl px-5 py-4`}>
        <IconCircleCheck className="h-6 w-6 shrink-0" style={{ color: "rgb(var(--tone-done-ink))" }} stroke={1.8} />
        <div>
          <p className="text-[15px] font-semibold text-ink">{t("act.allClear")}</p>
          <p className="text-xs text-ink-muted">{t("act.allClearSub")}</p>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="needs-you-now" className={`${CARD} overflow-hidden rounded-3xl`}>
      <div className="flex items-center justify-between px-4 pb-1 pt-3.5">
        <h2 id="needs-you-now" className="text-[15px] font-semibold text-ink">
          {t("act.title")}
        </h2>
        <span className="rounded-full bg-brand-600 px-2.5 py-0.5 text-xs font-semibold text-white">{items.length}</span>
      </div>
      <ul className="lg:grid lg:grid-cols-2 lg:gap-x-4 lg:px-0">
        {items.map((a, i) => {
          const tone = TONE[a.tone];
          return (
            <li
              key={a.key}
              className={`border-surface-border ${i > 0 ? "border-t" : ""} ${i === 1 ? "lg:border-t-0" : ""}`}
            >
              <Link
                href={a.href}
                className="flex min-h-[56px] items-center gap-3 px-4 py-2.5 transition hover:bg-surface-soft active:bg-surface-soft"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: tone.dot }} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{a.title}</span>
                  {a.sub && <span className="block truncate text-xs text-ink-muted">{a.sub}</span>}
                </span>
                {a.cta ? (
                  <span className="shrink-0 text-xs font-semibold text-brand-600">{a.cta}</span>
                ) : a.n !== undefined ? (
                  <span
                    className="shrink-0 rounded-full px-2.5 py-0.5 text-[13px] font-semibold tabular-nums"
                    style={{ background: tone.bg, color: tone.fg }}
                  >
                    {a.n}
                  </span>
                ) : (
                  <IconChevronRight className="h-5 w-5 shrink-0 text-ink-faint" stroke={1.8} />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
