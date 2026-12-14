"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/avatar";
import { profileImageUrl } from "@/lib/storage";
import { useT } from "@/lib/i18n/provider";
import { toastErr } from "@/lib/toast";
import { formatDate } from "@/lib/dates";
import { docExcerpt, type DocumentRow } from "@/lib/documents";
import { createDocument } from "@/app/(app)/documents/actions";

type Person = { id: string; name: string; avatar_path: string | null };

// The documents list: mine, and the ones teammates shared.
export default function DocumentsView({
  me,
  initial,
  people,
  customers,
}: {
  me: string;
  initial: DocumentRow[];
  people: Person[];
  customers: { id: string; name: string }[];
}) {
  const t = useT();
  const router = useRouter();
  const [tab, setTab] = useState<"mine" | "team">("mine");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);

  const personOf = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const customerOf = useMemo(() => new Map(customers.map((c) => [c.id, c.name])), [customers]);

  const mine = initial.filter((d) => d.created_by === me);
  const team = initial.filter((d) => d.created_by !== me);
  const needle = q.trim().toLocaleLowerCase("tr");
  const list = (tab === "mine" ? mine : team).filter(
    (d) =>
      !needle ||
      [d.title, d.number, d.body, customerOf.get(d.customer_id ?? "")]
        .filter(Boolean)
        .some((s) => String(s).toLocaleLowerCase("tr").includes(needle))
  );

  async function add() {
    if (creating) return;
    setCreating(true);
    const res = await createDocument();
    if ("error" in res && res.error) {
      setCreating(false);
      return toastErr(res.error);
    }
    router.push(`/documents/${(res as { document: DocumentRow }).document.id}`);
  }

  const tabs = [
    ["mine", t("doc.mine"), mine.length],
    ["team", t("doc.team"), team.length],
  ] as const;

  return (
    <div className="flex flex-col">
      <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink md:text-4xl">{t("doc.title")}</h1>
      <p className="mt-1 text-[15px] text-ink-muted">{t("doc.subtitle")}</p>

      {/* Toolbar: Mine / Team, then the blue New */}
      <div className="mt-4 flex items-center gap-1 border-b border-surface-border pb-2">
        <div role="tablist" aria-label={t("doc.title")} className="flex items-center gap-0.5">
          {tabs.map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] transition ${
                tab === id ? "bg-surface-soft font-semibold text-ink" : "font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
              }`}
            >
              {label}
              <span className="font-normal text-ink-faint">{n}</span>
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <button type="button" className="btn-primary h-8 shrink-0 gap-1.5 px-3 py-0" onClick={add} disabled={creating}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          {t("tasks.new")}
        </button>
      </div>

      <label className="mt-4 flex h-11 items-center gap-2.5 rounded-md bg-surface-soft px-3 text-ink-faint md:max-w-[720px]">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-[17px] w-[17px] shrink-0" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint"
          type="search"
          aria-label={t("doc.search")}
          placeholder={t("doc.search")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>

      {list.length === 0 ? (
        <div className="py-10 md:max-w-[720px]">
          <p className="text-sm text-ink-muted">
            {needle ? t("doc.noMatch") : tab === "mine" ? t("doc.emptyMine") : t("doc.emptyTeam")}
          </p>
          {tab === "mine" && !needle && (
            <button type="button" className="btn-ghost mt-3" onClick={add} disabled={creating}>
              + {t("doc.new")}
            </button>
          )}
        </div>
      ) : (
        <ul className="mt-3 md:max-w-[720px]">
          {list.map((d) => {
            const author = d.created_by ? personOf.get(d.created_by) : undefined;
            const customer = customerOf.get(d.customer_id ?? "");
            const excerpt = docExcerpt(d.body);
            return (
              <li key={d.id} className="border-b border-surface-border">
                <Link
                  href={`/documents/${d.id}`}
                  className="-mx-2 flex flex-col gap-1 rounded-md px-2 py-3.5 transition hover:bg-surface-soft"
                >
                  <span className="flex items-start gap-2.5">
                    <span className="min-w-0 flex-1 text-[15px] font-medium leading-snug text-ink">
                      {d.title || t("doc.untitled")}
                    </span>
                    {d.shared && tab === "mine" && (
                      <span
                        className="shrink-0 rounded px-2 py-0.5 text-xs font-medium"
                        style={{ background: "rgb(var(--tone-progress) / 0.16)", color: "rgb(var(--tone-progress-ink))" }}
                      >
                        {t("doc.sharedBadge")}
                      </span>
                    )}
                  </span>
                  <span className="truncate text-[13px] text-ink-muted">
                    {[d.number, customer, formatDate(d.updated_at.slice(0, 10))].filter(Boolean).join(", ")}
                  </span>
                  {excerpt && <span className="line-clamp-2 text-[13px] leading-relaxed text-ink-faint">{excerpt}</span>}
                  {tab === "team" && author && (
                    <span className="mt-1 flex items-center gap-1.5 text-[13px] text-ink-muted">
                      <Avatar id={author.id} name={author.name} src={profileImageUrl(author.avatar_path)} size={18} />
                      {author.name}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
