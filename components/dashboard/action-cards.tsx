"use client";

import Link from "next/link";
import {
  IconAlertTriangle,
  IconCalendarEvent,
  IconCalendarOff,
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
import { useLanguage, useT } from "@/lib/i18n/provider";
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
      <div className="flex items-center gap-3 rounded-lg bg-surface-soft px-4 py-3">
        <IconCircleCheck className="h-5 w-5 shrink-0" style={{ color: "rgb(var(--tone-done-ink))" }} stroke={1.8} />
        <div>
          <p className="text-[15px] font-medium text-ink">{t("act.allClear")}</p>
          <p className="text-[13px] text-ink-muted">{t("act.allClearSub")}</p>
        </div>
      </div>
    );
  }

  // A plain section: grey heading with the count, then one row per thing
  // waiting. The small pill says what to do with it, in the row's colour.
  return (
    <section aria-labelledby="needs-you-now">
      <div className="flex items-baseline justify-between">
        <h2 id="needs-you-now" className="text-sm font-semibold text-ink-muted">
          {t("act.title")}
        </h2>
        <span className="text-[13px] tabular-nums text-ink-faint">{items.length}</span>
      </div>
      <ul className="mt-1">
        {items.map((a) => {
          const tone = TONE[a.tone];
          const Kind = KIND[a.icon];
          return (
            <li key={a.key}>
              <Link
                href={a.href}
                className="-mx-2 flex min-h-[56px] items-center gap-3 rounded-md px-2 py-2 transition hover:bg-surface-soft active:bg-surface-soft"
              >
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-soft text-ink-muted"
                  aria-hidden
                >
                  <Kind.Icon className="h-4 w-4" stroke={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[15px] font-medium text-ink">{a.title}</span>
                    {a.n !== undefined && (
                      <span className="shrink-0 text-[13px] tabular-nums text-ink-faint">{a.n}</span>
                    )}
                  </span>
                  {a.sub && <span className="block truncate text-[13px] text-ink-muted">{a.sub}</span>}
                </span>
                <span
                  className="shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium"
                  style={{ background: tone.bg, color: tone.fg }}
                >
                  {t(Kind.verb)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// The engineer's "Waiting on you": one short line per thing, "2 report drafts
// to finish", with the verb as a plain button. Only the count carries colour.
export function WaitingRows({ items, title }: { items: ActionItem[]; title: string }) {
  const t = useT();
  const { lang } = useLanguage();
  if (items.length === 0) return null;
  const lower = (s: string) => s.charAt(0).toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB") + s.slice(1);
  return (
    <section aria-labelledby="waiting-on-you">
      <h2 id="waiting-on-you" className="text-sm font-semibold text-ink-muted">
        {title}
      </h2>
      <ul className="mt-1">
        {items.map((a) => {
          const tone = TONE[a.tone];
          const Kind = KIND[a.icon];
          return (
            <li key={a.key} className="border-b border-surface-border">
              <Link href={a.href} className="flex min-h-[52px] items-center gap-3 py-2">
                {a.n !== undefined && (
                  <span className="w-6 shrink-0 text-lg font-bold tabular-nums" style={{ color: tone.fg }}>
                    {a.n}
                  </span>
                )}
                <span className="min-w-0 flex-1 text-[15px] leading-snug text-ink">
                  {a.n !== undefined ? lower(a.title) : a.title}
                </span>
                <span className="btn-ghost h-[34px] shrink-0 px-3 py-0 text-[13px]">{t(Kind.verb)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
