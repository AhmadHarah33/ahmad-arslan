"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { SparePart } from "@/lib/types";
import Modal from "@/components/modal";
import { useLanguage, useT } from "@/lib/i18n/provider";
import type { Language } from "@/lib/i18n/dictionary";
import { toast, toastErr } from "@/lib/toast";
import { formatDate } from "@/lib/dates";
import { orderCode } from "@/lib/orders";
import {
  saveOrderList,
  listOrderLists,
  deleteOrderList,
  getOrderList,
  updateOrderList,
  type OrderListRow,
  type OrderListDetail,
} from "@/app/(app)/spare-parts/order-actions";

// Fetches the PDF and hands it to the browser as a download, the same way the
// customer history file does.
export async function downloadOrderPdf(id: string, lang: Language) {
  const res = await fetch(`/api/orders/${id}/pdf?lang=${lang}`);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error || "Could not generate the PDF.");
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const filename = match ? decodeURIComponent(match[1]) : "order.pdf";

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
    <div
      role="radiogroup"
      aria-label={t("order.pdfLang")}
      className="flex rounded-full bg-surface-soft p-0.5 text-xs"
    >
      {(["tr", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={lang === l}
          onClick={() => onChange(l)}
          className={`rounded-full px-2.5 py-0.5 font-medium ${
            lang === l ? "bg-brand-600 text-white" : "text-ink-muted"
          }`}
        >
          {l === "tr" ? "Türkçe" : "English"}
        </button>
      ))}
    </div>
  );
}

// Sticky bar shown while picking parts.
export function OrderBar({
  parts,
  pieces,
  onAddLow,
  onCreate,
  onCancel,
}: {
  parts: number;
  pieces: number;
  onAddLow: () => void;
  onCreate: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  // Portalled for the same reason as Fab: the app shell's backdrop-filter
  // would otherwise be the containing block for this fixed element. Sits above
  // the phone bottom nav (z-30, ~4.5rem tall).
  return createPortal(
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3 md:bottom-4"
    >
      <div className="glass glass-strong pointer-events-auto flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-2xl px-4 py-3 shadow-pop">
        <div className="mr-auto flex flex-col">
          <span className="text-sm font-semibold text-ink">
            {parts} {t("order.parts")} · {pieces} {t("order.pieces")}
          </span>
          {parts === 0 && (
            <span className="hidden text-xs text-ink-muted sm:block">{t("order.hint")}</span>
          )}
        </div>
        <button type="button" className="btn-ghost h-10 px-3 text-sm" onClick={onAddLow}>
          {t("order.addLow")}
        </button>
        <button type="button" className="btn-ghost h-10 px-3 text-sm" onClick={onCancel}>
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="btn-primary h-10 px-4 text-sm"
          onClick={onCreate}
          disabled={parts === 0}
        >
          {t("order.generate")}
        </button>
      </div>
    </div>,
    document.body
  );
}

// "How many of these are under warranty": a small quiet number next to the
// quantity, empty when none.
function WarrantyInput({
  value,
  max,
  onChange,
}: {
  value: number;
  max: number;
  onChange: (n: number) => void;
}) {
  const t = useT();
  return (
    <label className="flex shrink-0 items-center gap-1.5 text-[12px] text-ink-faint">
      <span className="hidden sm:inline">{t("order.warranty")}</span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={max}
        placeholder="0"
        aria-label={t("order.warrantyQty")}
        title={t("order.warrantyQty")}
        className="h-8 w-14 rounded-md border-0 bg-surface-soft px-2 text-right text-sm tabular-nums text-ink outline-none placeholder:text-ink-faint focus:ring-2 focus:ring-brand-600/30"
        value={value || ""}
        onChange={(e) => onChange(Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0))))}
      />
    </label>
  );
}

// Final review step: supplier / notes, PDF language, then save + download.
export function OrderModal({
  brandId,
  brandName,
  lines,
  onClose,
  onDone,
}: {
  brandId: string;
  brandName: string;
  lines: { part: SparePart; quantity: number }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const { lang: appLang } = useLanguage();
  const [lang, setLang] = useState<Language>(appLang);
  const [supplier, setSupplier] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  // How many pieces of each line are claimed under warranty (by part id).
  const [warranty, setWarranty] = useState<Record<string, number>>({});

  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await saveOrderList({
        company_id: brandId,
        supplier,
        notes,
        lines: lines.map((l) => ({
          spare_part_id: l.part.id,
          quantity: l.quantity,
          warranty_quantity: Math.min(l.quantity, warranty[l.part.id] ?? 0),
        })),
      });
      if (res.error || !res.id) {
        toastErr(res.error ?? "Could not save the order list.");
        return;
      }
      toast(t("order.saved"), "success");
      // The list is saved at this point; a failed PDF can be re-downloaded
      // from the history instead of losing the selection.
      try {
        await downloadOrderPdf(res.id, lang);
      } catch (e) {
        toastErr(e instanceof Error ? e.message : "Could not generate the PDF.");
      }
      onDone();
    } catch (e) {
      toastErr(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`${t("order.modalTitle")} · ${brandName}`}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-between gap-2">
          <LangPicker lang={lang} onChange={setLang} />
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={onClose}>
              {t("common.cancel")}
            </button>
            <button className="btn-primary" onClick={submit} disabled={busy}>
              {busy ? t("task.pdfPreparing") : t("order.saveDownload")}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="label">{t("order.supplier")}</label>
          <input
            className="input"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            placeholder={t("order.supplierPlaceholder")}
          />
        </div>
        <div>
          <label className="label">{t("order.notes")}</label>
          <textarea
            className="input min-h-[72px]"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <ul className="overflow-hidden rounded-2xl border border-surface-border">
          {lines.map(({ part, quantity }) => (
            <li
              key={part.id}
              className="flex items-center gap-3 border-b border-surface-border px-3.5 py-2 text-sm last:border-b-0"
            >
              <span className="w-24 shrink-0 truncate text-[13px] font-semibold text-brand-600">
                {part.part_number || "—"}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink">{part.name}</span>
              <WarrantyInput
                max={quantity}
                value={warranty[part.id] ?? 0}
                onChange={(n) => setWarranty((w) => ({ ...w, [part.id]: n }))}
              />
              <span className="font-bold tabular-nums text-ink">× {quantity}</span>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

// Past order lists: re-download or delete.
export function OrderHistoryModal({
  parts,
  canEdit,
  onClose,
}: {
  parts: SparePart[];
  canEdit: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const { lang: appLang } = useLanguage();
  const [lang, setLang] = useState<Language>(appLang);
  const [rows, setRows] = useState<OrderListRow[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<OrderListDetail | null>(null);

  function reload() {
    listOrderLists().then((r) => {
      if (r.error) toastErr(r.error);
      setRows(r.rows);
    });
  }
  useEffect(reload, []);

  async function edit(id: string) {
    setBusyId(id);
    const res = await getOrderList(id);
    setBusyId(null);
    if (res.error || !res.order) return toastErr(res.error ?? "Order list not found.");
    setEditing(res.order);
  }

  if (editing) {
    return (
      <OrderEditModal
        order={editing}
        parts={parts}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          reload();
        }}
      />
    );
  }

  async function download(id: string) {
    setBusyId(id);
    try {
      await downloadOrderPdf(id, lang);
    } catch (e) {
      toastErr(e instanceof Error ? e.message : "Could not generate the PDF.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: string) {
    if (!confirm(t("order.confirmDelete"))) return;
    const res = await deleteOrderList(id);
    if (res.error) return toastErr(res.error);
    setRows((prev) => prev?.filter((r) => r.id !== id) ?? null);
  }

  return (
    <Modal
      title={t("order.historyTitle")}
      onClose={onClose}
      footer={<LangPicker lang={lang} onChange={setLang} />}
    >
      {rows === null ? (
        <p className="py-6 text-center text-sm text-ink-muted">…</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-muted">{t("order.historyEmpty")}</p>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-surface-border">
          {rows.map((r) => (
            <li
              key={r.id}
              className="flex items-center gap-3 border-b border-surface-border px-3.5 py-2.5 last:border-b-0"
            >
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-semibold text-ink">
                  {orderCode(r.number)} · {r.company_name || "—"}
                </span>
                <span className="truncate text-xs text-ink-muted">
                  {[
                    formatDate(r.created_at),
                    `${r.lines} ${t("order.parts")} · ${r.pieces} ${t("order.pieces")}`,
                    r.warranty > 0 ? `${r.warranty} ${t("order.warranty").toLocaleLowerCase()}` : "",
                    r.supplier,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              <button
                className="text-sm font-medium text-brand-600 disabled:opacity-60"
                onClick={() => download(r.id)}
                disabled={busyId === r.id}
              >
                {busyId === r.id ? t("task.pdfPreparing") : `⭳ ${t("order.download")}`}
              </button>
              {canEdit && (
                <button
                  className="text-sm font-medium text-ink hover:underline disabled:opacity-60"
                  onClick={() => edit(r.id)}
                  disabled={busyId === r.id}
                >
                  {t("common.edit")}
                </button>
              )}
              {canEdit && (
              <button
                aria-label={t("common.delete")}
                className="text-sm hover:underline"
                style={{ color: "rgb(var(--tone-stuck-ink))" }}
                onClick={() => remove(r.id)}
              >
                {t("common.delete")}
              </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

type EditLine = {
  key: string;
  item_id?: string;
  spare_part_id: string | null;
  part_number: string;
  name: string;
  quantity: number;
  warranty_quantity: number;
};

// Change a saved list in place: supplier, notes, quantities, remove lines,
// add more parts of the same brand. Number and date stay the same.
function OrderEditModal({
  order,
  parts,
  onClose,
  onSaved,
}: {
  order: OrderListDetail;
  parts: SparePart[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useT();
  const [supplier, setSupplier] = useState(order.supplier);
  const [notes, setNotes] = useState(order.notes);
  const [lines, setLines] = useState<EditLine[]>(
    order.items.map((it) => ({ key: it.id, item_id: it.id, ...it }))
  );
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  const onList = new Set(lines.map((l) => l.spare_part_id).filter(Boolean));
  const q = search.trim().toLocaleLowerCase();
  const matches = q
    ? parts
        .filter(
          (p) =>
            p.company_id === order.company_id &&
            p.is_approved &&
            !onList.has(p.id) &&
            `${p.part_number} ${p.name}`.toLocaleLowerCase().includes(q)
        )
        .slice(0, 8)
    : [];

  function setQty(key: string, v: string) {
    const n = Math.max(0, Math.min(100000, Math.floor(Number(v) || 0)));
    setLines((prev) =>
      prev.map((l) =>
        l.key === key ? { ...l, quantity: n, warranty_quantity: Math.min(l.warranty_quantity, n) } : l
      )
    );
  }

  function setWarranty(key: string, n: number) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, warranty_quantity: n } : l)));
  }

  function add(p: SparePart) {
    setLines((prev) => [
      ...prev,
      {
        key: `new-${p.id}`,
        spare_part_id: p.id,
        part_number: p.part_number,
        name: p.name,
        quantity: 1,
        warranty_quantity: 0,
      },
    ]);
    setSearch("");
  }

  async function save() {
    if (busy) return;
    if (lines.length === 0) return toastErr(t("order.needOne"));
    if (lines.some((l) => l.quantity < 1)) return toastErr(t("order.qtyMissing"));
    setBusy(true);
    try {
      const res = await updateOrderList(order.id, {
        supplier,
        notes,
        lines: lines.map((l) =>
          l.item_id
            ? { item_id: l.item_id, quantity: l.quantity, warranty_quantity: l.warranty_quantity }
            : { spare_part_id: l.spare_part_id!, quantity: l.quantity, warranty_quantity: l.warranty_quantity }
        ),
      });
      if (res.error) return toastErr(res.error);
      toast(t("order.updated"), "success");
      onSaved();
    } catch (e) {
      toastErr(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`${t("order.editTitle")} · ${orderCode(order.number)} · ${order.company_name || "—"}`}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn-primary" onClick={save} disabled={busy}>
            {busy ? "…" : t("common.save")}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="label">{t("order.supplier")}</label>
          <input
            className="input"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            placeholder={t("order.supplierPlaceholder")}
          />
        </div>
        <div>
          <label className="label">{t("order.notes")}</label>
          <textarea
            className="input min-h-[72px]"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <ul className="overflow-hidden rounded-2xl border border-surface-border">
          {lines.length === 0 && (
            <li className="px-3.5 py-3 text-center text-sm text-ink-muted">{t("order.needOne")}</li>
          )}
          {lines.map((l) => (
            <li
              key={l.key}
              className="flex items-center gap-2 border-b border-surface-border px-3.5 py-2 text-sm last:border-b-0"
            >
              <span className="w-24 shrink-0 truncate text-[13px] font-semibold text-brand-600">
                {l.part_number || "—"}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink">{l.name}</span>
              <WarrantyInput
                max={l.quantity}
                value={l.warranty_quantity}
                onChange={(n) => setWarranty(l.key, n)}
              />
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={100000}
                aria-label={t("order.qty")}
                className="input h-9 w-20 px-2 text-right tabular-nums"
                value={l.quantity || ""}
                onChange={(e) => setQty(l.key, e.target.value)}
              />
              <button
                type="button"
                aria-label={t("common.remove")}
                title={t("common.remove")}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-surface-soft"
                style={{ color: "rgb(var(--tone-stuck-ink))" }}
                onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        {order.company_id && (
          <div>
            <label className="label">{t("order.addPart")}</label>
            <input
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("order.addPartPlaceholder")}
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
                        className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-surface-soft"
                        onClick={() => add(p)}
                      >
                        <span className="w-24 shrink-0 truncate text-[13px] font-semibold text-brand-600">
                          {p.part_number || "—"}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-ink">{p.name}</span>
                        <span className="text-brand-600">＋</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
