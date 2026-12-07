"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useT } from "@/lib/i18n/provider";
import { toastErr } from "@/lib/toast";
import { formatDate } from "@/lib/dates";
import { createDocument } from "@/app/(app)/documents/actions";

type Row = { id: string; number: string | null; title: string; updated_at: string };

// The documents linked to a customer that this user can see (their own and
// shared ones), plus a quick way to start one for them.
export default function CustomerDocuments({ customerId }: { customerId: string }) {
  const t = useT();
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    createClient()
      .from("documents")
      .select("id, number, title, updated_at")
      .eq("customer_id", customerId)
      .order("updated_at", { ascending: false })
      .limit(50)
      .then(({ data }) => alive && setRows((data ?? []) as Row[]));
    return () => {
      alive = false;
    };
  }, [customerId]);

  async function add() {
    if (busy) return;
    setBusy(true);
    const res = await createDocument(customerId);
    if ("error" in res && res.error) {
      setBusy(false);
      return toastErr(res.error);
    }
    router.push(`/documents/${(res as { document: { id: string } }).document.id}`);
  }

  return (
    <div>
      {rows === null ? (
        <div className="h-10 animate-pulse rounded-xl bg-surface-soft" />
      ) : rows.length === 0 ? (
        <p className="text-xs text-ink-faint">{t("doc.noneForCustomer")}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/documents/${r.id}`}
                className="flex items-center gap-2 rounded-xl border border-surface-border bg-surface px-3 py-2.5 text-[13px] transition hover:border-ink-faint"
              >
                <span className="min-w-0 flex-1 truncate font-semibold text-ink">{r.title || t("doc.untitled")}</span>
                <span className="shrink-0 text-[11px] text-ink-muted">
                  {r.number} · {formatDate(r.updated_at.slice(0, 10))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={add} disabled={busy} className="mt-2 text-sm font-semibold text-brand-600 disabled:opacity-60">
        + {t("doc.newForCustomer")}
      </button>
    </div>
  );
}
