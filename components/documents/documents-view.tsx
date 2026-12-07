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

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">{t("doc.title")}</h1>
          <p className="mt-1 text-sm text-ink-muted">{t("doc.subtitle")}</p>
        </div>
        <button type="button" className="btn-primary" onClick={add} disabled={creating}>
          + {t("doc.new")}
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="seg">
          <button
            type="button"
            className={`seg-btn ${tab === "mine" ? "seg-btn-on" : ""}`}
            aria-pressed={tab === "mine"}
            onClick={() => setTab("mine")}
          >
            {t("doc.mine")} <span className="text-ink-faint">{mine.length}</span>
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === "team" ? "seg-btn-on" : ""}`}
            aria-pressed={tab === "team"}
            onClick={() => setTab("team")}
          >
            {t("doc.team")} <span className="text-ink-faint">{team.length}</span>
          </button>
        </div>
        <input
          className="input h-10 w-full py-1.5 sm:w-auto sm:min-w-[220px] sm:flex-1 sm:max-w-xs"
          type="search"
          placeholder={t("doc.search")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      {list.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-surface-border px-4 py-10 text-center">
          <p className="text-sm text-ink-muted">
            {needle ? t("doc.noMatch") : tab === "mine" ? t("doc.emptyMine") : t("doc.emptyTeam")}
          </p>
          {tab === "mine" && !needle && (
            <button type="button" className="btn-primary mt-4" onClick={add} disabled={creating}>
              + {t("doc.new")}
            </button>
          )}
        </div>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {list.map((d) => {
            const author = d.created_by ? personOf.get(d.created_by) : undefined;
            const customer = customerOf.get(d.customer_id ?? "");
            const excerpt = docExcerpt(d.body);
            return (
              <li key={d.id}>
                <Link
                  href={`/documents/${d.id}`}
                  className="card flex h-full flex-col gap-1 rounded-2xl p-4 transition hover:border-ink-faint"
                >
                  <span className="flex items-start gap-2">
                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">
                      {d.title || t("doc.untitled")}
                    </span>
                    {d.shared && tab === "mine" && (
                      <span className="shrink-0 rounded-full bg-surface-soft px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
                        {t("doc.sharedBadge")}
                      </span>
                    )}
                  </span>
                  <span className="truncate text-xs text-ink-muted">
                    {[d.number, customer, formatDate(d.updated_at.slice(0, 10))].filter(Boolean).join(" · ")}
                  </span>
                  {excerpt && <span className="line-clamp-2 text-[13px] text-ink-faint">{excerpt}</span>}
                  {tab === "team" && author && (
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                      <Avatar id={author.id} name={author.name} src={profileImageUrl(author.avatar_path)} size={20} />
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
