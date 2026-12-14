"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import type { City, Company, Customer, MachineModel, Profile } from "@/lib/types";
import { isManager } from "@/lib/permissions";
import { useRouter } from "next/navigation";
import ImportExport from "@/components/data/import-export";
import { useT } from "@/lib/i18n/provider";
import { toastErr } from "@/lib/toast";
import { approveCustomer, rejectCustomer } from "@/app/(app)/customers/actions";
import PendingBadge from "@/components/pending-badge";
import CustomerModal from "./customer-modal";
import Modal from "@/components/modal";
import { formatDate } from "@/lib/dates";
import { compareNames } from "@/lib/sort";
import type { CustomerWarranty } from "@/lib/warranty";

const PAGE_SIZE = 25;

// A soft colour per customer for the initials tile, the same every time.
const TILE_TONES = ["--tone-progress", "--tone-done", "--tone-purple", "--tone-orange", "--tone-yellow"];
function tileTint(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const v = TILE_TONES[h % TILE_TONES.length];
  return { background: `rgb(var(${v}) / 0.16)`, color: `rgb(var(${v}-ink))` };
}

function initials(name: string) {
  const p = name.trim().split(/\s+/).filter(Boolean);
  if (p.length === 0) return "?";
  return (p[0][0] + (p[1] ? p[1][0] : p[0][1] ?? "")).toUpperCase();
}

export default function CustomersView({
  profile,
  initialCustomers,
  companies,
  cities,
  models,
  brandFilter,
  expiringWarranties,
  warranties,
  brandCounts,
  initialQuery = "",
  initialPending = false,
  openWarranty = false,
}: {
  // /customers?pending=1 (Home card): only customers with changes to review.
  initialPending?: boolean;
  // /customers?warranty=1 (Home card): open the ending-warranty list.
  openWarranty?: boolean;
  profile: Profile;
  initialCustomers: Customer[];
  companies: Company[];
  cities: City[];
  models: MachineModel[];
  brandFilter: string;
  // Customers with a machine whose warranty ends within 30 days (soonest first).
  expiringWarranties: { customer_id: string; date: string }[];
  // Each customer's computed warranty (installation date + the model's
  // catalog months, or an agreement extension). "manual" = nothing to compute.
  warranties: Record<string, CustomerWarranty>;
  // Customers per brand across the whole list ("__none__" = no brand).
  brandCounts: Record<string, number>;
  initialQuery?: string;
}) {
  const t = useT();
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [pendingOnly, setPendingOnly] = useState(initialPending);
  useEffect(() => setPendingOnly(initialPending), [initialPending]);
  const [cityFilter, setCityFilter] = useState<Set<string>>(() => new Set());
  const [sheet, setSheet] = useState(false);
  const [page, setPage] = useState(0);
  const [modal, setModal] = useState<{ open: boolean; customer: Customer | null }>(
    { open: false, customer: null }
  );
  // Everyone can act now (see the DB migration comment on "customers all
  // authenticated"); a non-manager's change just lands pending review, badged
  // right in this table. Managers additionally get Approve/Reject controls.
  const manager = isManager(profile);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return initialCustomers.filter((c) => {
      if (cityFilter.size > 0 && !cityFilter.has(c.location)) return false;
      if (pendingOnly && c.is_approved && !(c.customer_machines ?? []).some((m) => !m.is_approved)) return false;
      if (!q) return true;
      return [c.name, c.location, c.machine, c.serial_number, c.contact_person, c.company?.name]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [query, cityFilter, initialCustomers, pendingOnly]);

  // "All brands" is still split by brand: sort by brand name (no brand last),
  // then by customer, and a heading is dropped in wherever the brand changes.
  const sorted = useMemo(
    () =>
      filtered.slice().sort((a, b) => {
        const an = a.company?.name ?? "\uffff";
        const bn = b.company?.name ?? "\uffff";
        return compareNames(an, bn) || compareNames(a.name, b.name);
      }),
    [filtered]
  );

  // A new search or filter should start from the first page.
  useEffect(() => setPage(0), [query, cityFilter, brandFilter]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = sorted.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);

  const exportRows = initialCustomers.map((c) => ({
    name: c.name,
    city: c.location,
    model: c.machine,
    sn: c.serial_number,
    brand: c.company?.name ?? "",
  }));

  // Expiring warranties: customers with a machine whose warranty (factory date
  // or agreement extension) ends within 30 days. Computed on the server.
  const [expiringOpen, setExpiringOpen] = useState(openWarranty);
  useEffect(() => {
    if (openWarranty) setExpiringOpen(true);
  }, [openWarranty]);
  const expiring = useMemo(() => {
    const byId = new Map(initialCustomers.map((c) => [c.id, c]));
    return expiringWarranties
      .map((w) => ({ c: byId.get(w.customer_id), date: w.date }))
      .filter((x): x is { c: Customer; date: string } => !!x.c);
  }, [initialCustomers, expiringWarranties]);

  const cityList = useMemo(
    () => Array.from(new Set(initialCustomers.map((c) => c.location).filter(Boolean))).sort(),
    [initialCustomers]
  );


  function selectBrand(id: string) {
    const params = new URLSearchParams();
    if (id) params.set("brand", id);
    router.push(`/customers${params.toString() ? `?${params}` : ""}`);
  }

  function toggleCity(city: string) {
    setCityFilter((prev) => {
      const next = new Set(prev);
      if (next.has(city)) next.delete(city);
      else next.add(city);
      return next;
    });
  }

  const brandName =
    brandFilter === "__none__"
      ? t("customers.noBrand")
      : companies.find((c) => c.id === brandFilter)?.name ?? "";
  const activeCount = (brandFilter ? 1 : 0) + cityFilter.size;

  async function approve(id: string) {
    const res = await approveCustomer(id);
    if (res?.error) return toastErr(res.error);
    router.refresh();
  }

  async function reject(c: Customer) {
    const key =
      c.pending_action === "delete"
        ? "approval.rejectConfirmDelete"
        : c.pending_action === "insert"
        ? "approval.rejectConfirmInsert"
        : "approval.rejectConfirm";
    if (!confirm(t(key))) return;
    const res = await rejectCustomer(c.id);
    if (res?.error) return toastErr(res.error);
    router.refresh();
  }

  function machineLine(c: Customer) {
    if (c.machine) return c.machine;
    const n = c.customer_machines?.length ?? 0;
    return n > 0 ? `${t("customers.machines")}: ${n}` : t("customers.noMachinesYet");
  }

  // Warranty is the customer's In / Out flag (the old Active / Inactive
  // field). In turns amber when one of their machines' warranties ends soon.
  const expiringIds = useMemo(() => new Set(expiring.map((x) => x.c.id)), [expiring]);
  const isIn = (c: Customer) => {
    const w = warranties[c.id];
    return w && w.state !== "manual" ? w.state === "in" : c.status === "active";
  };
  function warrantyOf(c: Customer): { label: string; tone: string } {
    if (!isIn(c)) return { label: t("customers.warrantyOut"), tone: "--tone-neutral" };
    return {
      label: t("customers.warrantyIn"),
      tone: expiringIds.has(c.id) ? "--tone-warn" : "--tone-done",
    };
  }
  // "In warranty, until 03.2027" under the name, with a small dot: green, amber
  // when it ends within 30 days, grey when out. Replaces the In / Out pill.
  function WarrantyLine({ c }: { c: Customer }) {
    const w = warranties[c.id];
    const end = w?.end ? formatDate(w.end) : "";
    const inW = isIn(c);
    const soon = inW && expiringIds.has(c.id);
    const text = soon
      ? end ? t("customers.warrantyEndsOn").replace("{date}", end) : t("customers.inWarranty")
      : inW
        ? end ? t("customers.inWarrantyUntil").replace("{date}", end) : t("customers.inWarranty")
        : end ? t("customers.outWarrantyEnded").replace("{date}", end) : t("customers.outWarranty");
    const tone = soon ? "--tone-orange" : inW ? "--tone-done" : "--tone-neutral";
    return (
      <span
        className="mt-1 flex items-center gap-1.5 text-xs font-medium"
        style={{ color: inW ? `rgb(var(${tone}-ink))` : "rgb(var(--ink-muted))" }}
      >
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: `rgb(var(${tone}))` }} />
        {text}
      </span>
    );
  }

  const inWarrantyCount = useMemo(
    () => initialCustomers.filter(isIn).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initialCustomers, warranties]
  );
  const brandHeading = (c: Customer) => c.company?.name ?? t("customers.noBrand");

  function callHref(c: Customer) {
    const digits = c.contact_info.replace(/[^\d+]/g, "");
    return digits ? `tel:${digits}` : null;
  }

  const brandChips: { id: string; label: string }[] = [
    { id: "", label: t("customers.allBrands") },
    ...companies.map((c) => ({ id: c.id, label: c.name })),
    { id: "__none__", label: t("customers.noBrand") },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* Header: title and one sentence about the list. The warranties that
          end soon are a link inside it rather than a tile. */}
      <div className="min-w-0">
        <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink md:text-4xl">
          {t("customers.title")}
        </h1>
        <p className="mt-1 text-[15px] text-ink-muted">
          {t("customers.summary")
            .replace("{n}", String(initialCustomers.length))
            .replace("{c}", String(cityList.length))
            .replace("{w}", String(inWarrantyCount))}
          {expiring.length > 0 && (
            <>
              {" "}
              <button
                type="button"
                onClick={() => setExpiringOpen(true)}
                className="font-medium underline decoration-[rgb(var(--tone-warn-ink)/0.4)] underline-offset-[3px]"
                style={{ color: "rgb(var(--tone-warn-ink))" }}
              >
                {expiring.length} {t("customers.expiringSoon")}
              </button>
            </>
          )}
        </p>
      </div>

      {/* Toolbar: brand tabs on the left; filter, import/export and the blue
          New on the right. */}
      <div className="-mt-1 flex items-center gap-1 border-b border-surface-border pb-2">
        <div role="tablist" aria-label={t("customers.brand")} className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto">
          {brandChips.map((b) => {
            const n =
              b.id === ""
                ? Object.values(brandCounts).reduce((x, y) => x + y, 0)
                : brandCounts[b.id] ?? 0;
            const on = brandFilter === b.id;
            return (
              <button
                key={b.id || "all"}
                role="tab"
                aria-selected={on}
                onClick={() => selectBrand(b.id)}
                className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] transition ${
                  on ? "bg-surface-soft font-semibold text-ink" : "font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
                }`}
              >
                {b.label}
                <span className="hidden font-normal text-ink-faint sm:inline">{n}</span>
              </button>
            );
          })}
        </div>
        <span className="flex-1" />
        <button
          aria-label={t("customers.filters")}
          aria-haspopup="dialog"
          onClick={() => setSheet(true)}
          className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition md:hidden ${
            activeCount > 0 ? "bg-surface-soft text-ink" : "text-ink-muted hover:bg-surface-soft hover:text-ink"
          }`}
        >
          <FilterIcon className="h-[18px] w-[18px]" />
          {activeCount > 0 && (
            <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-brand-600" aria-hidden="true" />
          )}
        </button>
        <div className="hidden shrink-0 md:block [&_.btn-ghost]:h-8 [&_.btn-ghost]:border-0 [&_.btn-ghost]:px-2.5 [&_.btn-ghost]:py-0 [&_.btn-ghost]:text-[13px] [&_.btn-ghost]:text-ink-muted">
          <ImportExport
            kind="customers"
            columns={["name", "city", "model", "sn", "brand"]}
            exportRows={exportRows}
          />
        </div>
        <button
          type="button"
          onClick={() => setModal({ open: true, customer: null })}
          className="btn-primary ml-1 h-8 shrink-0 gap-1.5 px-3 py-0"
        >
          <PlusIcon className="h-3.5 w-3.5" />
          {t("tasks.new")}
        </button>
      </div>

      {expiringOpen && (
        <Modal title={t("customers.warrantyBanner")} onClose={() => setExpiringOpen(false)}>
          <ul className="overflow-hidden rounded-2xl border border-surface-border">
            {expiring.map(({ c, date }) => (
              <li key={c.id} className="border-b border-surface-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => {
                    setExpiringOpen(false);
                    setModal({ open: true, customer: c });
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-sm hover:bg-surface-soft"
                >
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">{c.name}</span>
                  <span className="shrink-0 tabular-nums" style={{ color: "rgb(var(--tone-warn-ink))" }}>
                    {formatDate(date)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      <label className="flex h-11 items-center gap-2 rounded-md bg-surface-soft px-3 text-ink-faint">
        <SearchIcon className="h-[17px] w-[17px] shrink-0" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("customers.searchPlaceholder")}
          aria-label={t("customers.searchPlaceholder")}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint"
        />
      </label>

      {pendingOnly && (
        <div className="flex">
          <button
            onClick={() => {
              setPendingOnly(false);
              if (initialPending) router.replace("/customers");
            }}
            className="flex h-8 items-center gap-1.5 rounded-md bg-surface-soft pl-2.5 pr-2 text-[13px] font-medium text-ink"
          >
            {t("act.customerEdits")} · {filtered.length} <span aria-hidden="true" className="text-sm text-ink-faint">×</span>
          </button>
        </div>
      )}

      {/* Active filter chips (phone) */}
      {activeCount > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 md:hidden">
          {brandFilter && (
            <button
              onClick={() => selectBrand("")}
              className="flex h-8 items-center gap-1.5 rounded-md bg-surface-soft pl-2.5 pr-2 text-[13px] font-medium text-ink"
            >
              {brandName} <span aria-hidden="true" className="text-sm text-ink-faint">×</span>
            </button>
          )}
          {Array.from(cityFilter).map((c) => (
            <button
              key={c}
              onClick={() => toggleCity(c)}
              className="flex h-8 items-center gap-1.5 rounded-md bg-surface-soft pl-2.5 pr-2 text-[13px] font-medium text-ink"
            >
              {c} <span aria-hidden="true" className="text-sm text-ink-faint">×</span>
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="py-10 text-center text-[15px] text-ink-muted">
          {t("customers.none")}
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <section
            aria-label={t("customers.title")}
            className="hidden md:block"
          >
            <div className="overflow-x-auto">
              <div className="min-w-[1050px]">
                <div className={`${ROW} border-b border-surface-border py-2 text-[13px] text-ink-muted`}>
                  <span>{t("customers.colCustomer")}</span>
                  <span>{t("customers.city")}</span>
                  <span>{t("customers.brand")}</span>
                  <span>{t("customers.sn")}</span>
                  <span>{t("customers.colContact")}</span>
                  <span>{t("customers.colWarranty")}</span>
                  <span />
                </div>
                {shown.map((c, i) => (
                  <Fragment key={c.id}>
                    {(i === 0 || brandHeading(shown[i - 1]) !== brandHeading(c)) && (
                      <div className="flex items-baseline gap-2 border-b border-surface-border px-2 pb-1.5 pt-6">
                        <span className="text-sm font-semibold text-ink">{brandHeading(c)}</span>
                        <span className="text-[13px] text-ink-faint">
                          {sorted.filter((x) => brandHeading(x) === brandHeading(c)).length}
                        </span>
                      </div>
                    )}
                  <div
                    key={c.id}
                    onClick={() => setModal({ open: true, customer: c })}
                    className={`${ROW} cursor-pointer border-b border-surface-border py-2 transition hover:bg-surface-soft`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface-soft text-xs font-semibold text-ink-muted"
                      >
                        {initials(c.name)}
                      </span>
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-sm font-medium text-ink">{c.name}</span>
                        <span className="truncate text-xs text-ink-muted">{machineLine(c)}</span>
                      </div>
                    </div>
                    <span className="truncate text-[13px] text-ink">{c.location || "—"}</span>
                    <span>
                      {c.company ? (
                        <span
                          className="inline-block max-w-full truncate rounded bg-surface-soft px-2 py-0.5 text-xs font-medium text-ink-muted"
                        >
                          {c.company.name}
                        </span>
                      ) : (
                        <span className="text-[13px] text-ink-faint">—</span>
                      )}
                    </span>
                    <span className="truncate text-[13px] tabular-nums text-ink-muted" title={c.serial_number}>
                      {c.serial_number || "—"}
                    </span>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-[13px] font-medium text-ink">
                        {c.contact_person || "—"}
                      </span>
                      <span className="truncate text-xs text-ink-muted">{c.contact_info}</span>
                    </div>
                    <div className="flex min-w-0 flex-col items-start gap-0.5">
                      {!c.is_approved ? (
                        <PendingBadge action={c.pending_action} />
                      ) : (
                        <WarrantyPill label={warrantyOf(c).label} tone={warrantyOf(c).tone} />
                      )}
                    </div>
                    <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                      {!c.is_approved && manager ? (
                        <div className="flex gap-1.5">
                          <button onClick={() => approve(c.id)} className="btn-primary h-8 px-2.5 text-xs">
                            {t("approval.approve")}
                          </button>
                          <button onClick={() => reject(c)} className="btn-ghost h-8 px-2.5 text-xs">
                            {t("approval.reject")}
                          </button>
                        </div>
                      ) : (
                        <button
                          aria-label={t("common.edit")}
                          onClick={() => setModal({ open: true, customer: c })}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted transition hover:bg-surface-soft hover:text-ink"
                        >
                          <PencilIcon className="h-[15px] w-[15px]" />
                        </button>
                      )}
                    </div>
                  </div>
                  </Fragment>
                ))}
                <div className="flex items-center justify-between px-2 py-3.5 text-[13px] text-ink-muted">
                  <span>
                    {t("pg.showing")} {page * PAGE_SIZE + 1}–{page * PAGE_SIZE + shown.length} {t("pg.of")} {filtered.length}
                  </span>
                  {pageCount > 1 && (
                    <div className="flex gap-1.5">
                      <button
                        disabled={page === 0}
                        onClick={() => setPage((p) => p - 1)}
                        className="btn-ghost h-8 px-3 py-0 text-[13px]"
                      >
                        {t("pg.prev")}
                      </button>
                      <button
                        disabled={page >= pageCount - 1}
                        onClick={() => setPage((p) => p + 1)}
                        className="btn-ghost h-8 px-3 py-0 text-[13px]"
                      >
                        {t("pg.next")}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Phone: plain rows under a grey brand heading */}
          <div className="flex flex-col md:hidden">
            {shown.map((c, i) => {
              const tel = callHref(c);
              const w = warrantyOf(c);
              const sub = [c.location, c.contact_person].filter(Boolean).join(", ") || machineLine(c);
              return (
                <Fragment key={c.id}>
                {(i === 0 || brandHeading(shown[i - 1]) !== brandHeading(c)) && (
                  <div className="flex items-baseline justify-between pb-1.5 pt-6 first:pt-2">
                    <span className="text-sm font-semibold text-ink-muted">{brandHeading(c)}</span>
                    <span className="text-[13px] text-ink-faint">
                      {sorted.filter((x) => brandHeading(x) === brandHeading(c)).length}
                    </span>
                  </div>
                )}
                <article
                  onClick={() => setModal({ open: true, customer: c })}
                  className="-mx-2 flex cursor-pointer items-center gap-3 rounded-md border-t border-surface-border px-2 py-3 transition active:bg-surface-soft"
                >
                  <span
                    className="flex h-10 w-10 shrink-0 self-start items-center justify-center rounded-md text-[13px] font-semibold"
                    style={tileTint(c.name)}
                  >
                    {initials(c.name)}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[15px] font-medium leading-snug text-ink">{c.name}</span>
                    <span className="mt-0.5 text-[13px] text-ink-muted">{sub}</span>
                    {!c.is_approved ? (
                      <span className="mt-1">
                        <PendingBadge action={c.pending_action} />
                      </span>
                    ) : (
                      <WarrantyLine c={c} />
                    )}
                  </div>
                  {/* The call button always takes the same spot (empty when
                      there is no number) so nothing shifts sideways. */}
                  {tel ? (
                    <a
                      href={tel}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`${t("customers.call")} ${c.contact_person || c.name}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-surface-border text-ink-muted transition active:bg-surface-soft"
                    >
                      <PhoneIcon className="h-[17px] w-[17px]" />
                    </a>
                  ) : (
                    <span className="w-10 shrink-0" aria-hidden="true" />
                  )}
                </article>
                </Fragment>
              );
            })}
            {pageCount > 1 && (
              <div className="flex items-center justify-between pt-3 text-[13px] text-ink-muted">
                <button
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                  className="btn-ghost h-10 px-4 py-0"
                >
                  {t("pg.prev")}
                </button>
                <span>
                  {page + 1} / {pageCount}
                </span>
                <button
                  disabled={page >= pageCount - 1}
                  onClick={() => setPage((p) => p + 1)}
                  className="btn-ghost h-10 px-4 py-0"
                >
                  {t("pg.next")}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {sheet && (
        <FilterSheet
          title={t("customers.filterTitle")}
          resetLabel={t("customers.reset")}
          applyLabel={`${t("customers.showResults")} (${filtered.length})`}
          brandLabel={t("customers.brand")}
          cityLabel={t("customers.city")}
          brandFilter={brandFilter}
          brandChips={brandChips.filter((b) => b.id !== "")}
          onBrand={(id) => selectBrand(id === brandFilter ? "" : id)}
          cities={cityList}
          cityFilter={cityFilter}
          onCity={toggleCity}
          onReset={() => {
            setCityFilter(new Set());
            if (brandFilter) selectBrand("");
          }}
          onClose={() => setSheet(false)}
        />
      )}

      {modal.open && (
        <CustomerModal
          profile={profile}
          companies={companies}
          cities={cities}
          models={models}
          customer={modal.customer}
          warranty={modal.customer ? warranties[modal.customer.id] ?? null : null}
          onClose={() => setModal({ open: false, customer: null })}
          onSaved={() => {
            setModal({ open: false, customer: null });
            router.refresh();
          }}
          onChanged={() => router.refresh()}
        />
      )}
    </div>
  );
}

const ROW =
  "grid grid-cols-[minmax(240px,1.6fr)_110px_120px_130px_minmax(200px,1.3fr)_100px_100px] items-center gap-3.5 px-5";

function WarrantyPill({ label, tone }: { label: string; tone: string }) {
  return (
    <span
      className="inline-flex shrink-0 items-center whitespace-nowrap rounded px-2 py-0.5 text-xs font-medium"
      style={{ background: `rgb(var(${tone}) / 0.16)`, color: `rgb(var(${tone}-ink))` }}
    >
      {label}
    </span>
  );
}

// Phone filter sheet: brand (one at a time — it is the URL filter the sidebar
// uses) and cities (any number).
function FilterSheet({
  title,
  resetLabel,
  applyLabel,
  brandLabel,
  cityLabel,
  brandFilter,
  brandChips,
  onBrand,
  cities,
  cityFilter,
  onCity,
  onReset,
  onClose,
}: {
  title: string;
  resetLabel: string;
  applyLabel: string;
  brandLabel: string;
  cityLabel: string;
  brandFilter: string;
  brandChips: { id: string; label: string }[];
  onBrand: (id: string) => void;
  cities: string[];
  cityFilter: Set<string>;
  onCity: (c: string) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end md:hidden">
      <div className="animate-overlay absolute inset-0 scrim" onClick={onClose} aria-hidden="true" />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="animate-window relative z-10 flex max-h-[80vh] w-full flex-col rounded-t-2xl bg-surface"
      >
        <div className="sheet-handle" />
        <div className="flex items-center justify-between px-5 pb-1">
          <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
          <button onClick={onReset} className="h-11 px-1 text-[13px] font-medium text-ink-muted">
            {resetLabel}
          </button>
        </div>
        <div className="flex flex-col gap-[18px] overflow-y-auto px-5 pb-4 pt-1.5">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-ink-muted">{brandLabel}</span>
            <div className="grid grid-cols-2 gap-2">
              {brandChips.map((b) => {
                const on = brandFilter === b.id;
                return (
                  <button
                    key={b.id}
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => onBrand(b.id)}
                    className={`flex h-[46px] items-center gap-2 rounded-md border px-3 text-left text-[13px] font-medium ${
                      on ? "border-brand-600 bg-brand-600/10 text-ink" : "border-surface-border text-ink"
                    }`}
                  >
                    <span
                      className={`flex h-[18px] w-[18px] items-center justify-center rounded-md border-[1.5px] text-[11px] text-white ${
                        on ? "border-brand-600 bg-brand-600" : "border-surface-border"
                      }`}
                    >
                      {on ? "✓" : ""}
                    </span>
                    <span className="truncate">{b.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {cities.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-ink-muted">{cityLabel}</span>
              <div className="flex flex-wrap gap-1.5">
                {cities.map((c) => {
                  const on = cityFilter.has(c);
                  return (
                    <button
                      key={c}
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => onCity(c)}
                      className={`h-10 rounded-md border px-3.5 text-[13px] font-medium ${
                        on ? "border-brand-600 bg-brand-600/10 text-ink" : "border-surface-border text-ink"
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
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
function PlusIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" {...p}>
      <path d="M12 5v14M5 12h14" />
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
function PhoneIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />
    </svg>
  );
}
