"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { SparePart } from "@/lib/types";
import Modal from "@/components/modal";
import { useLanguage, useT } from "@/lib/i18n/provider";
import type { Language } from "@/lib/i18n/dictionary";
import { toast, toastErr } from "@/lib/toast";
import { formatDate } from "@/lib/dates";
import { formatAmount, parseAmount, sanitizeAmount } from "@/lib/money";
import {
  saveSale,
  searchBuyers,
  listSales,
  getSale,
  deleteSale,
  setSaleConfirmed,
  type BuyerSuggestion,
  type Currency,
  type SaleDetail,
  type SaleRow,
} from "@/app/(app)/spare-parts/sale-actions";

const SYMBOL: Record<Currency, string> = { TRY: "₺", EUR: "€" };

function money(n: number, c: Currency) {
  return `${SYMBOL[c]}${formatAmount(n)}`;
}

// Same download trick as the order list PDF.
export async function downloadSalePdf(id: string, lang: Language) {
  const res = await fetch(`/api/sales/${id}/pdf?lang=${lang}`);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || "Could not generate the PDF.");
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const filename = match ? decodeURIComponent(match[1]) : "sale.pdf";
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function LangPicker({ lang, onChange }: { lang: Language; onChange: (l: Language) => void }) {
  const t = useT();
  return (
    <div role="radiogroup" aria-label={t("order.pdfLang")} className="flex rounded-full bg-surface-soft p-0.5 text-xs">
      {(["tr", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={lang === l}
          onClick={() => onChange(l)}
          className={`rounded-full px-2.5 py-0.5 font-medium ${lang === l ? "bg-brand-600 text-white" : "text-ink-muted"}`}
        >
          {l === "tr" ? "Türkçe" : "English"}
        </button>
      ))}
    </div>
  );
}

// The little "needs the accountant" dot, same size everywhere.
export function OpenDot({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block h-2 w-2 shrink-0 rounded-full ${className}`}
      style={{ background: "rgb(var(--tone-orange))" }}
    />
  );
}

type Line = {
  key: string;
  spare_part_id: string;
  part_number: string;
  name: string;
  stock: number;
  quantity: number;
  price: string; // text, so typing "3." works
  warranty: boolean;
};

// ----------------------------------------------------------------- Sell
export function SellModal({
  parts,
  sale,
  onClose,
  onSaved,
}: {
  parts: SparePart[];
  sale?: SaleDetail | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const { lang: appLang } = useLanguage();
  const [lang, setLang] = useState<Language>(appLang);
  const editing = !!sale;

  const [name, setName] = useState(sale?.buyer_name ?? "");
  const [phone, setPhone] = useState(sale?.buyer_phone ?? "");
  const [company, setCompany] = useState(sale?.buyer_company ?? "");
  const [address, setAddress] = useState(sale?.buyer_address ?? "");
  const [picked, setPicked] = useState<{ kind: "customer" | "buyer"; id: string } | null>(
    sale?.customer_id
      ? { kind: "customer", id: sale.customer_id }
      : sale?.buyer_id
      ? { kind: "buyer", id: sale.buyer_id }
      : null
  );
  const [suggestions, setSuggestions] = useState<BuyerSuggestion[]>([]);
  const [currency, setCurrency] = useState<Currency>(sale?.currency ?? "TRY");
  const [notes, setNotes] = useState(sale?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [downloadPdf, setDownloadPdf] = useState(!editing);

  const partById = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const [lines, setLines] = useState<Line[]>(() =>
    (sale?.items ?? []).map((it) => ({
      key: it.id,
      spare_part_id: it.spare_part_id ?? "",
      part_number: it.part_number,
      name: it.name,
      // Stock as it is now plus what this sale already took out of it.
      stock: (it.spare_part_id ? partById.get(it.spare_part_id)?.quantity ?? 0 : 0) + it.quantity,
      quantity: it.quantity,
      price: it.warranty ? "" : String(it.unit_price || ""),
      warranty: it.warranty,
    }))
  );
  const [search, setSearch] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);

  // Suggestions for the buyer box, a beat after typing stops.
  const typing = useRef(0);
  useEffect(() => {
    if (picked || name.trim().length < 1) return setSuggestions([]);
    const id = ++typing.current;
    const h = setTimeout(async () => {
      const r = await searchBuyers(name);
      if (id === typing.current) setSuggestions(r);
    }, 200);
    return () => clearTimeout(h);
  }, [name, picked]);

  function pick(s: BuyerSuggestion) {
    setPicked({ kind: s.kind, id: s.id });
    setName(s.name);
    setPhone(s.phone);
    setCompany(s.company);
    setAddress(s.address);
    setSuggestions([]);
  }

  const onList = new Set(lines.map((l) => l.spare_part_id));
  const q = search.trim().toLocaleLowerCase();
  const matches = q
    ? parts
        .filter((p) => p.is_approved && !onList.has(p.id) && `${p.part_number} ${p.name} ${p.company?.name ?? ""}`.toLocaleLowerCase().includes(q))
        .slice(0, 8)
    : [];

  function addPart(p: SparePart) {
    setLines((prev) => [
      ...prev,
      {
        key: `new-${p.id}`,
        spare_part_id: p.id,
        part_number: p.part_number,
        name: p.name,
        stock: p.quantity,
        quantity: 1,
        // Part prices are kept in euro, so only a euro sale can prefill.
        price: currency === "EUR" && p.price != null ? String(p.price) : "",
        warranty: false,
      },
    ]);
    setSearch("");
  }

  function patch(key: string, change: Partial<Line>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...change } : l)));
  }

  const total = lines.reduce(
    (n, l) => n + (l.warranty ? 0 : l.quantity * (parseAmount(l.price) ?? 0)),
    0
  );
  const tooMany = lines.find((l) => l.quantity > l.stock);

  async function submit() {
    if (busy) return;
    if (!name.trim()) return toastErr(t("sale.needName"));
    if (!picked && !phone.trim()) return toastErr(t("sale.needPhone"));
    if (lines.length === 0) return toastErr(t("sale.needPart"));
    if (lines.some((l) => l.quantity < 1)) return toastErr(t("order.qtyMissing"));
    if (tooMany) return toastErr(`${t("sale.notEnough")}: ${tooMany.part_number || tooMany.name} (${tooMany.stock})`);
    setBusy(true);
    try {
      const res = await saveSale({
        id: sale?.id,
        customer_id: picked?.kind === "customer" ? picked.id : null,
        buyer_id: picked?.kind === "buyer" ? picked.id : null,
        name,
        phone,
        company,
        address,
        currency,
        notes,
        lines: lines.map((l) => ({
          spare_part_id: l.spare_part_id,
          quantity: l.quantity,
          unit_price: l.warranty ? 0 : parseAmount(l.price) ?? 0,
          warranty: l.warranty,
        })),
      });
      if (res.error || !res.id) return toastErr(res.error ?? "Could not save the sale.");
      toast(t("sale.saved"), "success");
      if (downloadPdf) {
        try {
          await downloadSalePdf(res.id, lang);
        } catch (e) {
          toastErr(e instanceof Error ? e.message : "Could not generate the PDF.");
        }
      }
      onSaved();
    } catch (e) {
      toastErr(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `${t("sale.editTitle")} · ${sale!.number}` : t("sale.newTitle")}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <LangPicker lang={lang} onChange={setLang} />
            <label className="flex items-center gap-1.5 text-xs text-ink-muted">
              <input type="checkbox" checked={downloadPdf} onChange={(e) => setDownloadPdf(e.target.checked)} />
              {t("sale.downloadReceipt")}
            </label>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold tabular-nums text-ink">{money(total, currency)}</span>
            <button className="btn-ghost" onClick={onClose}>
              {t("common.cancel")}
            </button>
            <button className="btn-primary" onClick={submit} disabled={busy}>
              {busy ? "…" : editing ? t("common.save") : t("sale.sell")}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Who bought it */}
        <div className="relative">
          <label className="label">{t("sale.buyer")}</label>
          <input
            className="input"
            value={name}
            placeholder={t("sale.buyerPlaceholder")}
            onChange={(e) => {
              setName(e.target.value);
              if (picked) setPicked(null);
            }}
            autoComplete="off"
          />
          {picked && (
            <p className="mt-1 text-xs text-ink-faint">
              {picked.kind === "customer" ? t("sale.existingCustomer") : t("sale.earlierBuyer")}
            </p>
          )}
          {suggestions.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-surface-border bg-surface shadow-pop">
              {suggestions.map((s) => (
                <li key={`${s.kind}-${s.id}`} className="border-b border-surface-border last:border-b-0">
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-surface-soft"
                    onClick={() => pick(s)}
                  >
                    <span className="min-w-0 flex-1 truncate text-ink">{s.name}</span>
                    <span className="truncate text-xs text-ink-muted">{s.phone}</span>
                    <span className="shrink-0 rounded bg-surface-soft px-1.5 py-0.5 text-[11px] text-ink-muted">
                      {s.kind === "customer" ? t("sale.customerTag") : t("sale.buyerTag")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">{t("sale.phone")}</label>
            <input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <label className="label">{t("sale.company")}</label>
            <input className="input" value={company} onChange={(e) => setCompany(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="label">{t("sale.address")}</label>
          <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>

        {/* Currency */}
        <div className="flex items-center gap-2">
          <span className="text-sm text-ink-muted">{t("sale.currency")}</span>
          <div role="radiogroup" className="flex rounded-full bg-surface-soft p-0.5 text-xs">
            {(["TRY", "EUR"] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={currency === c}
                onClick={() => setCurrency(c)}
                className={`rounded-full px-3 py-0.5 font-medium ${currency === c ? "bg-brand-600 text-white" : "text-ink-muted"}`}
              >
                {SYMBOL[c]} {c === "TRY" ? "Lira" : "Euro"}
              </button>
            ))}
          </div>
        </div>

        {/* Parts */}
        <ul className="overflow-visible rounded-2xl border border-surface-border">
          {lines.length === 0 && (
            <li className="px-3.5 py-3 text-center text-sm text-ink-muted">{t("sale.needPart")}</li>
          )}
          {lines.map((l) => (
            <li
              key={l.key}
              className="relative flex items-center gap-2 border-b border-surface-border px-3.5 py-2 text-sm last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <span className="block truncate text-ink">{l.name}</span>
                <span className="block truncate text-xs text-ink-faint">
                  {[l.part_number, `${t("sale.inStock")} ${l.stock}`].filter(Boolean).join(" · ")}
                </span>
              </div>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                aria-label={t("order.qty")}
                className="input h-9 w-16 px-2 text-right tabular-nums"
                style={l.quantity > l.stock ? { color: "rgb(var(--tone-stuck-ink))" } : undefined}
                value={l.quantity || ""}
                onChange={(e) =>
                  patch(l.key, { quantity: Math.max(0, Math.min(100000, Math.floor(Number(e.target.value) || 0))) })
                }
              />
              {l.warranty ? (
                <span className="chip tone-purple w-20 shrink-0 justify-center">{t("order.warranty")}</span>
              ) : (
                <input
                  inputMode="decimal"
                  aria-label={t("sale.price")}
                  placeholder={SYMBOL[currency]}
                  className="input h-9 w-20 px-2 text-right tabular-nums"
                  value={l.price}
                  onChange={(e) => patch(l.key, { price: sanitizeAmount(e.target.value) })}
                />
              )}
              <button
                type="button"
                aria-label={t("sale.more")}
                aria-haspopup="menu"
                aria-expanded={menuFor === l.key}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-surface-soft"
                onClick={() => setMenuFor(menuFor === l.key ? null : l.key)}
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                  <circle cx="5" cy="12" r="1.8" />
                  <circle cx="12" cy="12" r="1.8" />
                  <circle cx="19" cy="12" r="1.8" />
                </svg>
              </button>
              {menuFor === l.key && (
                <div
                  role="menu"
                  className="absolute right-3 top-full z-20 mt-1 w-56 overflow-hidden rounded-xl border border-surface-border bg-surface py-1 shadow-pop"
                >
                  <button
                    role="menuitemcheckbox"
                    aria-checked={l.warranty}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink hover:bg-surface-soft"
                    onClick={() => {
                      patch(l.key, { warranty: !l.warranty });
                      setMenuFor(null);
                    }}
                  >
                    <span className="w-4 text-brand-600">{l.warranty ? "✓" : ""}</span>
                    {t("sale.underWarranty")}
                  </button>
                  <button
                    role="menuitem"
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-soft"
                    style={{ color: "rgb(var(--tone-stuck-ink))" }}
                    onClick={() => {
                      setLines((prev) => prev.filter((x) => x.key !== l.key));
                      setMenuFor(null);
                    }}
                  >
                    <span className="w-4" />
                    {t("common.remove")}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {tooMany && (
          <p className="text-xs" style={{ color: "rgb(var(--tone-stuck-ink))" }}>
            {t("sale.notEnough")}: {tooMany.part_number || tooMany.name} ({t("sale.inStock")} {tooMany.stock})
          </p>
        )}

        <div>
          <label className="label">{t("sale.addPart")}</label>
          <input
            className="input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("sale.addPartPlaceholder")}
          />
          {q && (
            <ul className="mt-1 overflow-hidden rounded-2xl border border-surface-border">
              {matches.length === 0 ? (
                <li className="px-3.5 py-2 text-sm text-ink-muted">{t("order.noMatch")}</li>
              ) : (
                matches.map((p) => (
                  <li key={p.id} className="border-b border-surface-border last:border-b-0">
                    <button
                      type="button"
                      className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-surface-soft disabled:opacity-50"
                      onClick={() => addPart(p)}
                      disabled={p.quantity < 1}
                    >
                      <span className="w-24 shrink-0 truncate text-[13px] font-semibold text-brand-600">
                        {p.part_number || "—"}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink">{p.name}</span>
                      <span className="shrink-0 text-xs text-ink-muted">
                        {p.company?.name ? `${p.company.name} · ` : ""}
                        {t("sale.inStock")} {p.quantity}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>

        <div>
          <label className="label">{t("order.notes")}</label>
          <textarea className="input min-h-[60px]" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

// ----------------------------------------------------------- Past sales
export function SalesHistoryModal({
  parts,
  isHead,
  onClose,
  onChanged,
}: {
  parts: SparePart[];
  isHead: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const t = useT();
  const { lang: appLang } = useLanguage();
  const [lang, setLang] = useState<Language>(appLang);
  const [rows, setRows] = useState<SaleRow[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<SaleDetail | null>(null);

  function reload() {
    listSales().then((r) => {
      if (r.error) toastErr(r.error);
      setRows(r.rows);
    });
  }
  useEffect(reload, []);

  async function edit(id: string) {
    setBusyId(id);
    const res = await getSale(id);
    setBusyId(null);
    if (res.error || !res.sale) return toastErr(res.error ?? "Sale not found.");
    setEditing(res.sale);
  }

  async function download(id: string) {
    setBusyId(id);
    try {
      await downloadSalePdf(id, lang);
    } catch (e) {
      toastErr(e instanceof Error ? e.message : "Could not generate the PDF.");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmRow(r: SaleRow) {
    setBusyId(r.id);
    const res = await setSaleConfirmed(r.id, !r.confirmed_at);
    setBusyId(null);
    if (res.error) return toastErr(res.error);
    reload();
    onChanged();
  }

  async function remove(id: string) {
    if (!confirm(t("sale.confirmDelete"))) return;
    const res = await deleteSale(id);
    if (res.error) return toastErr(res.error);
    setRows((prev) => prev?.filter((r) => r.id !== id) ?? null);
    onChanged();
  }

  if (editing) {
    return (
      <SellModal
        parts={parts}
        sale={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
          onChanged();
        }}
      />
    );
  }

  return (
    <Modal title={t("sale.historyTitle")} onClose={onClose} footer={<LangPicker lang={lang} onChange={setLang} />}>
      {rows === null ? (
        <p className="py-6 text-center text-sm text-ink-muted">…</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-muted">{t("sale.historyEmpty")}</p>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-surface-border">
          {rows.map((r) => {
            // Confirmed sales are locked for the organizer; the head can still change them.
            const canChange = isHead || !r.confirmed_at;
            return (
              <li key={r.id} className="border-b border-surface-border px-3.5 py-2.5 last:border-b-0">
                <div className="flex items-center gap-3">
                  {!r.confirmed_at && (
                    <span title={t("sale.notConfirmed")}>
                      <OpenDot />
                    </span>
                  )}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-semibold text-ink">
                      {r.number} · {r.buyer_name}
                    </span>
                    <span className="truncate text-xs text-ink-muted">
                      {[
                        formatDate(r.created_at),
                        `${r.lines} ${t("order.parts")} · ${r.pieces} ${t("order.pieces")}`,
                        money(r.total, r.currency),
                      ].join(" · ")}
                    </span>
                  </div>
                  <button
                    className="text-sm font-medium text-brand-600 disabled:opacity-60"
                    onClick={() => download(r.id)}
                    disabled={busyId === r.id}
                  >
                    {busyId === r.id ? t("task.pdfPreparing") : `⭳ ${t("sale.receipt")}`}
                  </button>
                  {canChange && (
                    <button
                      className="text-sm font-medium text-ink hover:underline disabled:opacity-60"
                      onClick={() => edit(r.id)}
                      disabled={busyId === r.id}
                    >
                      {t("common.edit")}
                    </button>
                  )}
                  {canChange && (
                    <button
                      className="text-sm hover:underline"
                      style={{ color: "rgb(var(--tone-stuck-ink))" }}
                      onClick={() => remove(r.id)}
                    >
                      {t("common.delete")}
                    </button>
                  )}
                </div>
                <div className="mt-1.5 pl-5">
                  {r.confirmed_at ? (
                    <button
                      className="text-xs text-ink-faint hover:underline disabled:no-underline"
                      style={{ color: "rgb(var(--tone-done-ink))" }}
                      onClick={() => confirmRow(r)}
                      disabled={!isHead || busyId === r.id}
                      title={isHead ? t("sale.undoConfirm") : undefined}
                    >
                      ✓ {t("sale.confirmedOn")} {formatDate(r.confirmed_at)}
                    </button>
                  ) : (
                    <button
                      className="rounded-md bg-surface-soft px-2.5 py-1 text-xs font-medium text-ink hover:bg-surface-border disabled:opacity-60"
                      onClick={() => confirmRow(r)}
                      disabled={busyId === r.id}
                    >
                      {t("sale.confirmQuestion")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
