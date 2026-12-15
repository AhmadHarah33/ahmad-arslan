"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Company, Profile, SparePart } from "@/lib/types";
import { isManager } from "@/lib/permissions";
import { saveCompany } from "@/app/(app)/spare-parts/actions";
import { approveSparePart, rejectSparePart } from "@/app/(app)/spare-parts/actions";
import { deleteBrand } from "@/app/(app)/catalog/actions";
import Modal from "@/components/modal";
import ImportExport from "@/components/data/import-export";
import { useT } from "@/lib/i18n/provider";
import { toast, toastErr } from "@/lib/toast";
import PendingBadge from "@/components/pending-badge";
import { OrderBar, OrderModal, OrderHistoryModal } from "./order-list";
import { SellModal, SalesHistoryModal, OpenDot } from "./sale";
import { photoUrl } from "@/lib/storage";
import { formatAmount } from "@/lib/money";
import PhotoLightbox from "./photo-lightbox";
import PartModal from "./part-modal";
import { useAction } from "@/lib/use-action";
import { compareNames, comparePartNumbers } from "@/lib/sort";

type Stock = "ok" | "low" | "neg";
type Sort = "company" | "qty" | "price" | "name";

// Below zero = the count went negative (parts were used faster than they were
// recorded in), which is its own "go and recount" state, not just "low".
function stockOf(p: SparePart): Stock {
  if (p.quantity < 0) return "neg";
  if ((p.min_quantity ?? 0) > 0 && p.quantity <= (p.min_quantity ?? 0)) return "low";
  return "ok";
}

const STOCK_VAR: Record<Stock, string> = {
  ok: "--tone-done",
  low: "--tone-warn",
  neg: "--tone-stuck",
};

// Small square preview in the row. Clicking it zooms rather than opening the
// row, so `stopPropagation` — the whole row is a click target. A part with no
// photo keeps the same footprint so the name column stays aligned.
function Thumbnail({
  part,
  onZoom,
  size = 44,
}: {
  part: SparePart;
  onZoom: () => void;
  size?: number;
}) {
  const first = part.spare_part_photos?.[0];
  const extra = (part.spare_part_photos?.length ?? 0) - 1;
  const box = { width: size, height: size };

  if (!first) {
    return (
      <div
        style={box}
        className="flex shrink-0 items-center justify-center rounded-md bg-surface-soft text-ink-faint"
      >
        <ImageIcon className="h-5 w-5" />
      </div>
    );
  }

  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onZoom();
      }}
      style={box}
      aria-label={`${part.name} — photo`}
      className="relative block shrink-0 overflow-hidden rounded-md bg-surface-soft transition hover:ring-2 hover:ring-brand-600/40"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photoUrl(first.storage_path)}
        alt=""
        loading="lazy"
        className="h-full w-full object-cover"
      />
      {extra > 0 && (
        <span className="absolute bottom-0 right-0 rounded-tl bg-black/70 px-1 text-[10px] font-medium leading-tight text-white">
          +{extra}
        </span>
      )}
    </button>
  );
}

export default function SparePartsView({
  profile,
  companies,
  parts,
  brandFilter,
  initialQuery = "",
  openSales = 0,
  autoOpen = "",
}: {
  profile: Profile;
  companies: Company[];
  parts: SparePart[];
  brandFilter: string;
  initialQuery?: string;
  /** Sales still waiting for the accountant (head and organizer). */
  openSales?: number;
  /** "sales" opens Past sales straight away (the Home reminder links here). */
  autoOpen?: string;
}) {
  const t = useT();
  const router = useRouter();
  const manager = isManager(profile);
  const [query, setQuery] = useState(initialQuery);
  const [stockFilter, setStockFilter] = useState<Set<Stock>>(() => new Set());
  const [sort, setSort] = useState<Sort>("company");
  const [sheet, setSheet] = useState(false);
  const [companyModal, setCompanyModal] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const { run: submitCompany, pending: savingCompany } = useAction(saveCompany, {
    onSuccess: () => {
      setCompanyName("");
      setCompanyModal(false);
      router.refresh();
    },
  });
  const [partModal, setPartModal] = useState<{ open: boolean; part: SparePart | null }>(
    { open: false, part: null }
  );
  // Photo blown up from the row thumbnail. Separate from partModal so a
  // quick visual check never drags the whole edit form open.
  const [lightbox, setLightbox] = useState<SparePart | null>(null);

  const counts = useMemo(() => {
    const c: Record<Stock, number> = { ok: 0, low: 0, neg: 0 };
    for (const p of parts) c[stockOf(p)]++;
    return c;
  }, [parts]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return parts.filter((p) => {
      if (stockFilter.size > 0 && !stockFilter.has(stockOf(p))) return false;
      if (!q) return true;
      return [p.name, p.part_number, p.notes, p.company?.name]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [query, parts, stockFilter]);

  // Parts are grouped under a brand heading. Any other sort flattens them into
  // one ordered list instead.
  const groups = useMemo(() => {
    if (sort !== "company") {
      const rows = filtered.slice().sort((a, b) => {
        if (sort === "qty") return a.quantity - b.quantity;
        if (sort === "price") return (b.price ?? 0) - (a.price ?? 0);
        return compareNames(a.name, b.name);
      });
      return rows.length ? [{ id: "__flat__", name: "", rows }] : [];
    }
    const byBrand = new Map<string, { id: string; name: string; rows: SparePart[] }>();
    for (const p of filtered) {
      const id = p.company_id ?? "__none__";
      if (!byBrand.has(id)) {
        byBrand.set(id, { id, name: p.company?.name ?? t("customers.noBrand"), rows: [] });
      }
      byBrand.get(id)!.rows.push(p);
    }
    for (const g of byBrand.values()) {
      g.rows.sort(
        (a, b) => comparePartNumbers(a.part_number, b.part_number) || compareNames(a.name, b.name)
      );
    }
    return [...byBrand.values()].sort((a, b) => compareNames(a.name, b.name));
  }, [filtered, sort, t]);

  // --- Order list: pick parts + quantities, one brand per list ---------------
  const [ordering, setOrdering] = useState(false);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [orderModal, setOrderModal] = useState(false);
  const [historyModal, setHistoryModal] = useState(false);
  const [sellModal, setSellModal] = useState(false);
  const [salesModal, setSalesModal] = useState(autoOpen === "sales" && isManager(profile));

  const orderLines = useMemo(
    () =>
      parts
        .filter((p) => (picked[p.id] ?? 0) > 0)
        .sort(
          (a, b) =>
            comparePartNumbers(a.part_number, b.part_number) || compareNames(a.name, b.name)
        )
        .map((part) => ({ part, quantity: picked[part.id] })),
    [parts, picked]
  );
  const pickedBrandId = useMemo(() => {
    const first = Object.keys(picked)[0];
    return first ? parts.find((p) => p.id === first)?.company_id ?? "" : "";
  }, [parts, picked]);
  const pieces = orderLines.reduce((s, l) => s + l.quantity, 0);

  // Low stock suggests topping back up to the minimum; anything else starts at 1.
  const suggestedQty = (p: SparePart) =>
    stockOf(p) === "ok" ? 1 : Math.max((p.min_quantity ?? 0) - p.quantity, 1);

  function togglePick(p: SparePart) {
    if (pickedBrandId && p.company_id !== pickedBrandId) return;
    setPicked((prev) => {
      const next = { ...prev };
      if (p.id in next) delete next[p.id];
      else next[p.id] = suggestedQty(p);
      return next;
    });
  }

  function setPickQty(p: SparePart, qty: number) {
    setPicked((prev) => ({ ...prev, [p.id]: Number.isFinite(qty) ? Math.floor(qty) : 0 }));
  }

  function addLowStock() {
    const brands = new Set(filtered.map((p) => p.company_id));
    const target = pickedBrandId || brandFilter || (brands.size === 1 ? [...brands][0] : "");
    if (!target) return toastErr(t("order.pickBrandFirst"));
    const low = parts.filter((p) => p.company_id === target && stockOf(p) !== "ok");
    if (low.length === 0) return toast(t("order.noLow"), "info");
    setPicked((prev) => {
      const next = { ...prev };
      for (const p of low) if (!(p.id in next)) next[p.id] = suggestedQty(p);
      return next;
    });
  }

  function endOrdering() {
    setOrdering(false);
    setOrderModal(false);
    setPicked({});
  }

  function addCompany() {
    if (!companyName.trim()) return;
    submitCompany(null, companyName);
  }

  function selectBrand(id: string) {
    const params = new URLSearchParams();
    if (id) params.set("brand", id);
    router.push(`/spare-parts${params.toString() ? `?${params}` : ""}`);
  }

  function toggleStock(s: Stock) {
    setStockFilter((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  }

  const [deletingBrand, setDeletingBrand] = useState(false);
  async function removeBrand(id: string) {
    if (!confirm(t("catalog.confirmDeleteBrand"))) return;
    setDeletingBrand(true);
    const res = await deleteBrand(id);
    setDeletingBrand(false);
    if (res?.error) return toastErr(res.error);
    selectBrand("");
    router.refresh();
  }

  async function approve(id: string) {
    const res = await approveSparePart(id);
    if (res?.error) return toastErr(res.error);
    router.refresh();
  }

  async function reject(p: SparePart) {
    const key =
      p.pending_action === "delete"
        ? "approval.rejectConfirmDelete"
        : p.pending_action === "insert"
        ? "approval.rejectConfirmInsert"
        : "approval.rejectConfirm";
    if (!confirm(t(key))) return;
    const res = await rejectSparePart(p.id);
    if (res?.error) return toastErr(res.error);
    router.refresh();
  }

  const stockLabel = (s: Stock) =>
    t(s === "ok" ? "parts.inStock" : s === "low" ? "parts.lowStock" : "parts.belowZero");

  const activeCount = (brandFilter ? 1 : 0) + stockFilter.size + (sort !== "company" ? 1 : 0);
  const brandName = companies.find((c) => c.id === brandFilter)?.name ?? "";
  const sortLabel: Record<Sort, string> = {
    company: t("parts.sortCompany"),
    qty: t("parts.sortQty"),
    price: t("parts.sortPrice"),
    name: t("parts.sortName"),
  };

  const stockChips: { id: "" | Stock; label: string }[] = [
    { id: "", label: t("parts.allParts") },
    { id: "ok", label: t("parts.inStock") },
    { id: "low", label: t("parts.lowStock") },
    { id: "neg", label: t("parts.belowZero") },
  ];

  // Photo list is the default; the grid is for matching a part by eye.
  const [view, setViewState] = useState<"list" | "grid">("list");
  useEffect(() => {
    if (localStorage.getItem("parts.view") === "grid") setViewState("grid");
  }, []);
  function setView(v: "list" | "grid") {
    setViewState(v);
    localStorage.setItem("parts.view", v);
  }

  const openPart = (p: SparePart) =>
    ordering ? togglePick(p) : setPartModal({ open: true, part: p });
  const price = (p: SparePart) => (p.price != null ? `€${formatAmount(p.price)}` : "");
  const groupTitle = (g: { name: string; rows: SparePart[] }) => (
    <h2 className="mb-1 flex items-baseline gap-2 text-sm font-semibold text-ink-muted">
      <span className="truncate">{g.name || sortLabel[sort]}</span>
      <span className="font-normal text-ink-faint">{g.rows.length}</span>
    </h2>
  );
  const tool =
    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-ink-muted transition hover:bg-surface-soft hover:text-ink";

  function StockTag({ p }: { p: SparePart }) {
    if (!p.is_approved) return <PendingBadge action={p.pending_action} />;
    const s = stockOf(p);
    return (
      <span
        className="whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium"
        style={{ background: `rgb(var(${STOCK_VAR[s]}) / 0.16)`, color: `rgb(var(${STOCK_VAR[s]}-ink))` }}
      >
        {stockLabel(s)}
      </span>
    );
  }

  function ApproveButtons({ p }: { p: SparePart }) {
    return (
      <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
        <button onClick={() => approve(p.id)} className="btn-primary h-8 px-2.5 text-xs">
          {t("approval.approve")}
        </button>
        <button onClick={() => reject(p)} className="btn-ghost h-8 px-2.5 text-xs">
          {t("approval.reject")}
        </button>
      </div>
    );
  }

  return (
    <div className={`flex flex-col ${ordering ? "pb-28" : ""}`}>
      {/* Header */}
      <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink md:text-4xl">
        {t("parts.title")}
      </h1>
      <p className="mt-1 text-[15px] text-ink-muted">
        {t("parts.summary")
          .replace("{n}", String(parts.length))
          .replace("{c}", String(companies.length))}
        {counts.low > 0 && (
          <>
            {" "}
            <button
              className="underline decoration-dotted underline-offset-4"
              style={{ color: "rgb(var(--tone-warn-ink))" }}
              onClick={() => setStockFilter(new Set(["low"]))}
            >
              {t("parts.summaryLow").replace("{n}", String(counts.low))}
            </button>
          </>
        )}
        {counts.neg > 0 && (
          <>
            {" "}
            <button
              className="underline decoration-dotted underline-offset-4"
              style={{ color: "rgb(var(--tone-stuck-ink))" }}
              onClick={() => setStockFilter(new Set(["neg"]))}
            >
              {t("parts.summaryNeg").replace("{n}", String(counts.neg))}
            </button>
          </>
        )}
      </p>

      {/* Toolbar: stock tabs, view switch, filter, New */}
      <div className="mt-4 flex items-center gap-1 border-b border-surface-border pb-2">
        <div role="tablist" aria-label={t("parts.stock")} className="no-scrollbar hidden min-w-0 items-center gap-0.5 overflow-x-auto md:flex">
          {stockChips.map((c) => {
            const on = c.id === "" ? stockFilter.size === 0 : stockFilter.size === 1 && stockFilter.has(c.id);
            const n = c.id === "" ? parts.length : counts[c.id];
            return (
              <button
                key={c.id || "all"}
                role="tab"
                aria-selected={on}
                onClick={() => setStockFilter(c.id === "" ? new Set() : new Set([c.id]))}
                className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] transition ${
                  on ? "bg-surface-soft font-semibold text-ink" : "font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
                }`}
              >
                {c.label}
                <span className="font-normal text-ink-faint">{n}</span>
              </button>
            );
          })}
        </div>
        <span className="flex-1" />
        <div role="group" aria-label={t("parts.view")} className="flex items-center gap-0.5">
          <button
            aria-label={t("parts.viewList")}
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
            className={`icon-btn h-9 w-9 ${view === "list" ? "bg-surface-soft text-ink" : "text-ink-muted"}`}
          >
            <ListIcon className="h-[17px] w-[17px]" />
          </button>
          <button
            aria-label={t("parts.viewGrid")}
            aria-pressed={view === "grid"}
            onClick={() => setView("grid")}
            className={`icon-btn h-9 w-9 ${view === "grid" ? "bg-surface-soft text-ink" : "text-ink-muted"}`}
          >
            <GridIcon className="h-[17px] w-[17px]" />
          </button>
        </div>
        <button
          aria-label={t("parts.filterSort")}
          aria-haspopup="dialog"
          onClick={() => setSheet(true)}
          className="icon-btn relative h-9 w-9 text-ink-muted md:hidden"
        >
          <FilterIcon className="h-[17px] w-[17px]" />
          {activeCount > 0 && (
            <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-brand-600" />
          )}
        </button>
        <button
          className="btn-primary ml-1 h-8 shrink-0 gap-1.5 px-3 py-0"
          onClick={() => setPartModal({ open: true, part: null })}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" className="h-3.5 w-3.5" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
          {t("tasks.new")}
        </button>
        {manager && (
          <button className="btn-ghost h-8 shrink-0 gap-1.5 px-3 py-0 text-[13px]" onClick={() => setSellModal(true)}>
            {t("sale.sell")}
          </button>
        )}
      </div>

      {/* Search, then the less-used tools */}
      <div className="mt-4 flex flex-wrap items-center gap-x-1 gap-y-2">
        <label className="mr-2 flex h-11 min-w-0 flex-1 basis-[260px] items-center gap-2.5 rounded-md bg-surface-soft px-3 text-ink-faint">
          <SearchIcon className="h-[17px] w-[17px] shrink-0" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("parts.searchPlaceholder")}
            aria-label={t("parts.searchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint"
          />
        </label>
        <select
          className="hidden h-8 rounded-md border-0 bg-transparent px-2 text-[13px] font-medium text-ink-muted outline-none hover:bg-surface-soft md:block"
          value={brandFilter}
          aria-label={t("parts.company")}
          onChange={(e) => selectBrand(e.target.value)}
        >
          <option value="">{t("parts.allCompanies")}</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {manager && brandFilter && (
          <button
            className={`${tool} hidden md:inline-flex`}
            style={{ color: "rgb(var(--tone-stuck-ink))" }}
            onClick={() => removeBrand(brandFilter)}
            disabled={deletingBrand}
          >
            {t("parts.deleteCompany")}
          </button>
        )}
        {manager && (
          <>
            <button className={tool} onClick={() => setHistoryModal(true)}>
              {t("order.history")}
            </button>
            <button className={tool} onClick={() => setSalesModal(true)}>
              {t("sale.history")}
              {openSales > 0 && (
                <span className="inline-flex items-center gap-1 text-[12px] tabular-nums text-ink-faint">
                  <OpenDot />
                  {openSales}
                </span>
              )}
            </button>
            <button
              aria-pressed={ordering}
              className={ordering ? `${tool} bg-brand-600/10 !text-brand-600` : tool}
              onClick={() => (ordering ? endOrdering() : setOrdering(true))}
            >
              {t("order.start")}
            </button>
          </>
        )}
        <div className="[&_.btn-ghost]:h-8 [&_.btn-ghost]:border-0 [&_.btn-ghost]:px-2.5 [&_.btn-ghost]:text-[13px] [&_.btn-ghost]:font-medium [&_.btn-ghost]:text-ink-muted">
          <ImportExport
            kind="parts"
            columns={["company", "name", "part_number", "quantity", "price"]}
            exportRows={parts.map((p) => ({
              company: p.company?.name ?? "",
              name: p.name,
              part_number: p.part_number,
              quantity: p.quantity,
              price: p.price ?? "",
            }))}
          />
        </div>
        <button className={`${tool} hidden md:inline-flex`} onClick={() => setCompanyModal(true)}>
          {t("parts.newCompany")}
        </button>
      </div>

      {/* Active filter chips (phone) */}
      {activeCount > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 md:hidden">
          {brandFilter && <Chip label={brandName} onRemove={() => selectBrand("")} />}
          {Array.from(stockFilter).map((s) => (
            <Chip key={s} label={stockLabel(s)} onRemove={() => toggleStock(s)} />
          ))}
          {sort !== "company" && <Chip label={sortLabel[sort]} onRemove={() => setSort("company")} />}
        </div>
      )}

      {companies.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-muted">
          {t("parts.noCompanies")} {t("parts.startInventory")}
        </p>
      ) : filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-muted">{t("parts.noPartsHere")}</p>
      ) : view === "grid" ? (
        /* Photo grid */
        <div className="mt-2 flex flex-col">
          {groups.map((g) => (
            <section key={g.id} className="mt-6">
              {groupTitle(g)}
              <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))] sm:gap-x-4">
                {g.rows.map((p) => {
                  const s = stockOf(p);
                  const on = p.id in picked;
                  const locked = ordering && !!pickedBrandId && p.company_id !== pickedBrandId;
                  const first = p.spare_part_photos?.[0];
                  return (
                    <li key={p.id} className={`min-w-0 ${locked ? "opacity-40" : ""}`}>
                      <button
                        type="button"
                        onClick={() => openPart(p)}
                        title={locked ? t("order.otherBrand") : undefined}
                        className="group block w-full text-left"
                      >
                        <span
                          className={`relative block aspect-square overflow-hidden rounded-[10px] bg-surface-soft ${
                            on ? "ring-2 ring-brand-600" : ""
                          }`}
                        >
                          {first ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={photoUrl(first.storage_path)}
                              alt=""
                              loading="lazy"
                              className="h-full w-full object-cover transition group-hover:scale-[1.02]"
                            />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-ink-faint">
                              <ImageIcon className="h-7 w-7" />
                            </span>
                          )}
                          {ordering && (
                            <span className="absolute left-2 top-2">
                              <PickBox on={on} disabled={locked} />
                            </span>
                          )}
                        </span>
                        <span className="mt-2 line-clamp-2 text-sm font-medium leading-snug text-ink">
                          {p.name}
                        </span>
                        <span className="mt-0.5 flex justify-between gap-2 text-[13px] tabular-nums text-ink-muted">
                          <span className="truncate">{p.part_number || "—"}</span>
                          <span>{price(p)}</span>
                        </span>
                        <span className="mt-0.5 block text-[13px] tabular-nums">
                          {!p.is_approved ? (
                            <PendingBadge action={p.pending_action} />
                          ) : s === "ok" ? (
                            <span className="text-ink-muted">
                              <strong className="font-semibold text-ink">{p.quantity}</strong> {t("parts.inStockLower")}
                            </span>
                          ) : (
                            <span style={{ color: `rgb(var(${STOCK_VAR[s]}-ink))` }}>
                              <strong className="font-semibold">{p.quantity}</strong> · {stockLabel(s)}
                            </span>
                          )}
                        </span>
                      </button>
                      {ordering && on && (
                        <div className="mt-1.5">
                          <QtyInput value={picked[p.id]} label={t("order.qty")} onChange={(n) => setPickQty(p, n)} />
                        </div>
                      )}
                      {!p.is_approved && manager && !ordering && (
                        <div className="mt-1.5">
                          <ApproveButtons p={p} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <>
          {/* Desktop: photo list as a table */}
          <section aria-label={t("parts.title")} className="mt-4 hidden md:block">
            <div className="overflow-x-auto">
              <div className={ordering ? "min-w-[1080px]" : "min-w-[900px]"}>
                <div className={`${ordering ? ROW_ORDER : ROW} border-b border-surface-border py-2 text-[13px] text-ink-muted`}>
                  {ordering && <span />}
                  <span />
                  <span>{t("parts.partNumber")}</span>
                  <span>{t("parts.partName")}</span>
                  <span className="text-right">{t("parts.quantity")}</span>
                  <span className="text-right">{t("parts.price")}</span>
                  <span>{t("task.status")}</span>
                  {ordering && <span className="text-center">{t("order.qty")}</span>}
                  <span />
                </div>
                {groups.map((g) => (
                  <Fragment key={g.id}>
                    {g.name && (
                      <div className="flex items-center gap-2 border-b border-surface-border px-3 pb-1.5 pt-5">
                        <span className="text-[13px] font-semibold text-ink">{g.name}</span>
                        <span className="text-[13px] text-ink-faint">{g.rows.length}</span>
                        {manager && g.id !== "__none__" && (
                          <button
                            onClick={() => removeBrand(g.id)}
                            disabled={deletingBrand}
                            className="ml-auto text-xs hover:underline"
                            style={{ color: "rgb(var(--tone-stuck-ink))" }}
                          >
                            {t("parts.deleteCompany")}
                          </button>
                        )}
                      </div>
                    )}
                    {g.rows.map((p) => {
                      const on = p.id in picked;
                      const locked = ordering && !!pickedBrandId && p.company_id !== pickedBrandId;
                      return (
                        <div
                          key={p.id}
                          onClick={() => openPart(p)}
                          className={`${ordering ? ROW_ORDER : ROW} cursor-pointer border-b border-surface-border py-2 transition hover:bg-surface-soft ${
                            on ? "bg-brand-600/[0.06]" : ""
                          } ${locked ? "cursor-not-allowed opacity-40" : ""}`}
                          title={locked ? t("order.otherBrand") : undefined}
                        >
                          {ordering && <PickBox on={on} disabled={locked} />}
                          <Thumbnail part={p} onZoom={() => setLightbox(p)} size={40} />
                          <span className="truncate text-[13px] tabular-nums text-ink-muted">
                            {p.part_number || "—"}
                          </span>
                          <span className="truncate text-sm text-ink">{p.name}</span>
                          <span
                            className={`text-right text-sm font-semibold tabular-nums ${p.quantity <= 0 ? "text-ink-faint" : "text-ink"}`}
                          >
                            {p.quantity}
                          </span>
                          <span className="text-right text-sm tabular-nums text-ink-muted">{price(p) || "—"}</span>
                          <span>
                            <StockTag p={p} />
                          </span>
                          {ordering && (
                            <div className="flex justify-center" onClick={(e) => e.stopPropagation()}>
                              {on && (
                                <QtyInput value={picked[p.id]} label={t("order.qty")} onChange={(n) => setPickQty(p, n)} />
                              )}
                            </div>
                          )}
                          <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                            {!p.is_approved && manager ? (
                              <ApproveButtons p={p} />
                            ) : (
                              <button
                                aria-label={t("common.edit")}
                                onClick={() => setPartModal({ open: true, part: p })}
                                className="icon-btn h-8 w-8 text-ink-faint hover:text-ink"
                              >
                                <PencilIcon className="h-[15px] w-[15px]" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </Fragment>
                ))}
              </div>
            </div>
          </section>

          {/* Phone: photo list */}
          <div className="md:hidden">
            {groups.map((g) => (
              <section key={g.id} className="mt-6">
                {groupTitle(g)}
                {g.rows.map((p) => {
                  const s = stockOf(p);
                  const on = p.id in picked;
                  const locked = ordering && !!pickedBrandId && p.company_id !== pickedBrandId;
                  return (
                    <div
                      key={p.id}
                      onClick={() => openPart(p)}
                      className={`-mx-2 flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 transition hover:bg-surface-soft ${
                        on ? "bg-brand-600/[0.06]" : ""
                      } ${locked ? "opacity-40" : ""}`}
                    >
                      {ordering && <PickBox on={on} disabled={locked} />}
                      <Thumbnail part={p} onZoom={() => setLightbox(p)} size={56} />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-[15px] font-medium text-ink">{p.name}</span>
                        <span className="truncate text-[13px] tabular-nums text-ink-muted">
                          {[p.part_number, sort !== "company" ? p.company?.name : "", price(p)]
                            .filter(Boolean)
                            .join(", ")}
                        </span>
                        {(!p.is_approved || s !== "ok") && (
                          <span className="mt-1">
                            <StockTag p={p} />
                          </span>
                        )}
                      </div>
                      {ordering && on && (
                        <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
                          <QtyInput value={picked[p.id]} label={t("order.qty")} onChange={(n) => setPickQty(p, n)} />
                        </div>
                      )}
                      <span
                        className={`min-w-[40px] shrink-0 text-right text-[15px] font-semibold tabular-nums ${
                          p.quantity <= 0 ? "text-ink-faint" : "text-ink"
                        }`}
                      >
                        {p.quantity}
                      </span>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
        </>
      )}

      {sheet && (
        <FilterSheet
          t={t}
          companies={companies}
          brandFilter={brandFilter}
          onBrand={(id) => selectBrand(id === brandFilter ? "" : id)}
          stockFilter={stockFilter}
          onStock={toggleStock}
          stockLabel={stockLabel}
          sort={sort}
          sortLabel={sortLabel}
          onSort={setSort}
          applyLabel={`${t("parts.showParts")} (${filtered.length})`}
          onReset={() => {
            setStockFilter(new Set());
            setSort("company");
            if (brandFilter) selectBrand("");
          }}
          onClose={() => setSheet(false)}
        />
      )}

      {companyModal && (
        <Modal title={t("parts.newCompany")} onClose={() => setCompanyModal(false)}>
          <div className="space-y-4">
            <div>
              <label className="label">{t("parts.companyName")}</label>
              <input
                className="input"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder={t("parts.companyPlaceholder")}
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setCompanyModal(false)}>
                {t("common.cancel")}
              </button>
              <button className="btn-primary" onClick={addCompany} disabled={savingCompany}>
                {savingCompany ? t("common.saving") : t("common.add")}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {ordering && (
        <OrderBar
          parts={orderLines.length}
          pieces={pieces}
          onAddLow={addLowStock}
          onCreate={() => setOrderModal(true)}
          onCancel={endOrdering}
        />
      )}

      {orderModal && orderLines.length > 0 && (
        <OrderModal
          brandId={pickedBrandId}
          brandName={orderLines[0].part.company?.name ?? ""}
          lines={orderLines}
          onClose={() => setOrderModal(false)}
          onDone={endOrdering}
        />
      )}

      {historyModal && (
        <OrderHistoryModal parts={parts} canEdit={manager} onClose={() => setHistoryModal(false)} />
      )}

      {sellModal && (
        <SellModal
          parts={parts}
          onClose={() => setSellModal(false)}
          onSaved={() => {
            setSellModal(false);
            router.refresh();
          }}
        />
      )}

      {salesModal && (
        <SalesHistoryModal
          parts={parts}
          isHead={profile.role === "head"}
          onClose={() => setSalesModal(false)}
          onChanged={() => router.refresh()}
        />
      )}

      {lightbox && (
        <PhotoLightbox
          photos={lightbox.spare_part_photos ?? []}
          title={lightbox.name}
          onClose={() => setLightbox(null)}
        />
      )}

      {partModal.open && (
        <PartModal
          profile={profile}
          companies={companies}
          part={partModal.part}
          onClose={() => setPartModal({ open: false, part: null })}
          onChanged={() => {
            setPartModal({ open: false, part: null });
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

const ROW =
  "grid grid-cols-[40px_110px_minmax(220px,1fr)_80px_90px_130px_120px] items-center gap-x-5 px-3";

// Same columns as ROW with a tick box in front and the order-quantity column
// before the actions.
const ROW_ORDER =
  "grid grid-cols-[22px_40px_110px_minmax(220px,1fr)_80px_90px_130px_110px_120px] items-center gap-x-4 px-3";

function PickBox({ on, disabled }: { on: boolean; disabled: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md border-[1.5px] text-[13px] text-white ${
        on ? "border-brand-600 bg-brand-600" : "border-surface-border bg-surface"
      } ${disabled ? "opacity-50" : ""}`}
    >
      {on ? "✓" : ""}
    </span>
  );
}

function QtyInput({
  value,
  label,
  onChange,
}: {
  value: number;
  label: string;
  onChange: (n: number) => void;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={1}
      aria-label={label}
      value={value || ""}
      onChange={(e) => onChange(e.target.valueAsNumber)}
      // An empty / zero box would silently drop the line, so snap back to 1.
      onBlur={() => value < 1 && onChange(1)}
      className="input h-9 w-20 px-2 text-center font-semibold tabular-nums"
    />
  );
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <button
      onClick={onRemove}
      aria-label={`Remove filter ${label}`}
      className="flex h-[34px] items-center gap-1.5 rounded-full bg-brand-600 pl-3 pr-2 text-xs font-medium text-white"
    >
      {label} <span aria-hidden="true" className="text-sm text-brand-200">×</span>
    </button>
  );
}

function FilterSheet({
  t,
  companies,
  brandFilter,
  onBrand,
  stockFilter,
  onStock,
  stockLabel,
  sort,
  sortLabel,
  onSort,
  applyLabel,
  onReset,
  onClose,
}: {
  t: ReturnType<typeof useT>;
  companies: Company[];
  brandFilter: string;
  onBrand: (id: string) => void;
  stockFilter: Set<Stock>;
  onStock: (s: Stock) => void;
  stockLabel: (s: Stock) => string;
  sort: Sort;
  sortLabel: Record<Sort, string>;
  onSort: (s: Sort) => void;
  applyLabel: string;
  onReset: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end md:hidden">
      <div className="animate-overlay absolute inset-0 scrim" onClick={onClose} aria-hidden="true" />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={t("parts.filterSort")}
        className="animate-window relative z-10 flex max-h-[85vh] w-full flex-col rounded-t-2xl bg-surface"
      >
        <div className="sheet-handle" />
        <div className="flex items-center justify-between px-5 pb-1">
          <h2 className="text-[17px] font-semibold text-ink">{t("parts.filterSort")}</h2>
          <button onClick={onReset} className="h-11 px-1 text-[13px] font-medium text-ink-muted">
            {t("customers.reset")}
          </button>
        </div>
        <div className="flex flex-col gap-[18px] overflow-y-auto px-5 pb-4 pt-1.5">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-ink-muted">{t("parts.company")}</span>
            <div className="grid grid-cols-2 gap-2">
              {companies.map((c) => {
                const on = brandFilter === c.id;
                return (
                  <button
                    key={c.id}
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => onBrand(c.id)}
                    className={`flex h-[46px] items-center gap-2 rounded-[13px] border px-3 text-left text-[13px] font-medium ${
                      on ? "border-brand-600 bg-brand-600/10 text-brand-600" : "border-surface-border text-ink"
                    }`}
                  >
                    <span
                      className={`flex h-[18px] w-[18px] items-center justify-center rounded-md border-[1.5px] text-[11px] text-white ${
                        on ? "border-brand-600 bg-brand-600" : "border-surface-border"
                      }`}
                    >
                      {on ? "✓" : ""}
                    </span>
                    <span className="truncate">{c.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-ink-muted">{t("parts.stock")}</span>
            <div className="flex flex-wrap gap-1.5">
              {(["ok", "low", "neg"] as Stock[]).map((s) => {
                const on = stockFilter.has(s);
                return (
                  <button
                    key={s}
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => onStock(s)}
                    className={`flex h-10 items-center gap-2 rounded-full border px-3.5 text-[12.5px] font-medium ${
                      on ? "border-brand-600 bg-brand-600/10 text-brand-600" : "border-surface-border text-ink"
                    }`}
                  >
                    <span className="h-[7px] w-[7px] rounded-full" style={{ background: `rgb(var(${STOCK_VAR[s]}))` }} />
                    {stockLabel(s)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-ink-muted">{t("parts.sortBy")}</span>
            <div role="radiogroup" className="flex flex-col overflow-hidden rounded-[14px] border border-surface-border">
              {(Object.keys(sortLabel) as Sort[]).map((k) => {
                const on = sort === k;
                return (
                  <button
                    key={k}
                    role="radio"
                    aria-checked={on}
                    onClick={() => onSort(k)}
                    className="flex min-h-[46px] items-center border-b border-surface-border px-3.5 text-left text-[13.5px] text-ink last:border-b-0"
                  >
                    <span className="flex-1">{sortLabel[k]}</span>
                    <span
                      className={`flex h-[18px] w-[18px] items-center justify-center rounded-full border-[1.5px] ${
                        on ? "border-brand-800" : "border-surface-border"
                      }`}
                    >
                      {on && <span className="h-2 w-2 rounded-full bg-brand-600" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div
          className="border-t border-surface-border px-5 pt-3"
          style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}
        >
          <button
            onClick={onClose}
            className="btn-primary h-12 w-full"
          >
            {applyLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

/* --- inline icons --- */
function SearchIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...p}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </svg>
  );
}
function FilterIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...p}>
      <path d="M4 6h16M7 12h10M10 18h4" />
    </svg>
  );
}
function PencilIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
    </svg>
  );
}
function ImageIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" {...p}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m21 16-5-5-8 8" />
    </svg>
  );
}

function ListIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true" {...p}>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <rect x="3.5" y="4.5" width="3" height="3" rx=".5" />
      <rect x="3.5" y="10.5" width="3" height="3" rx=".5" />
      <rect x="3.5" y="16.5" width="3" height="3" rx=".5" />
    </svg>
  );
}

function GridIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true" {...p}>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </svg>
  );
}
