"use client";

import Link from "next/link";
import {
  IconAlertTriangle,
  IconCalendarEvent,
  IconCalendarOff,
  IconChevronRight,
  IconCircleCheck,
  IconClock,
  IconFileText,
  IconInbox,
  IconPackage,
  IconPencil,
  IconPlayerPlay,
  IconShieldCheck,
  IconSignature,
  IconUserQuestion,
} from "@tabler/icons-react";
import { useT } from "@/lib/i18n/provider";
import type { ActionIcon, ActionItem, ActionTone } from "@/lib/home-actions";
import type { StringKey } from "@/lib/i18n/dictionary";

// Each kind of row has its own picture and its own verb, so "continue this
// job", "get this signed" and "start these" never look alike.
const KIND: Record<ActionIcon, { Icon: typeof IconInbox; verb: StringKey }> = {
  play: { Icon: IconPlayerPlay, verb: "act.verb.continue" },
  alert: { Icon: IconAlertTriangle, verb: "act.verb.check" },
  draft: { Icon: IconFileText, verb: "act.verb.finish" },
  sign: { Icon: IconSignature, verb: "act.verb.sign" },
  inbox: { Icon: IconInbox, verb: "act.verb.start" },
  calendar: { Icon: IconCalendarEvent, verb: "act.verb.open" },
  parts: { Icon: IconPackage, verb: "act.verb.review" },
  clock: { Icon: IconClock, verb: "act.verb.review" },
  edit: { Icon: IconPencil, verb: "act.verb.review" },
  user: { Icon: IconUserQuestion, verb: "act.verb.assign" },
  date: { Icon: IconCalendarOff, verb: "act.verb.setDate" },
  shield: { Icon: IconShieldCheck, verb: "act.verb.open" },
  box: { Icon: IconPackage, verb: "act.verb.open" },
};

// Same card look as the dashboards (kept here to avoid an import cycle).
const CARD = "rounded-[28px] dark-card border border-surface-border bg-surface shadow-card";

// Tile, count and verb share the row's status colour.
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
          const Kind = KIND[a.icon];
          return (
            <li
              key={a.key}
              className={`border-surface-border ${i > 0 ? "border-t" : ""} ${i === 1 ? "lg:border-t-0" : ""}`}
            >
              <Link
                href={a.href}
                className="flex min-h-[60px] items-center gap-3 px-4 py-2.5 transition hover:bg-surface-soft active:bg-surface-soft"
              >
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={{ background: tone.bg, color: tone.fg }}
                  aria-hidden
                >
                  <Kind.Icon className="h-5 w-5" stroke={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-ink">{a.title}</span>
                    {a.n !== undefined && (
                      <span
                        className="shrink-0 rounded-full px-1.5 text-[11px] font-semibold leading-[18px] tabular-nums"
                        style={{ background: tone.bg, color: tone.fg }}
                      >
                        {a.n}
                      </span>
                    )}
                  </span>
                  {a.sub && <span className="block truncate text-xs text-ink-muted">{a.sub}</span>}
                </span>
                <span
                  className="flex shrink-0 items-center gap-0.5 rounded-full py-1.5 pl-3 pr-2 text-xs font-semibold"
                  style={{ background: tone.bg, color: tone.fg }}
                >
                  {t(Kind.verb)}
                  <IconChevronRight className="h-3.5 w-3.5" stroke={2.2} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
