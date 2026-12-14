"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { City, Company, MachineModel, Profile } from "@/lib/types";
import { isManager } from "@/lib/permissions";
import { useT } from "@/lib/i18n/provider";
import { toastErr } from "@/lib/toast";
import {
  createBrand,
  createCity,
  createModel,
  deleteBrand,
  deleteCity,
  deleteModel,
  renameBrand,
  renameCity,
  renameModel,
  setModelWarranty,
} from "@/app/(app)/catalog/actions";

export default function CatalogView({
  profile,
  companies,
  models,
  cities,
}: {
  profile: Profile;
  companies: Company[];
  models: MachineModel[];
  cities: City[];
}) {
  const t = useT();
  const router = useRouter();
  const manager = isManager(profile);
  // Which brand's models are expanded. Brands usually have a handful of
  // models each, so showing all of them at once is noise.
  const [openBrand, setOpenBrand] = useState<string | null>(companies[0]?.id ?? null);
  // Phone: one panel at a time. On desktop both show.
  const [tab, setTab] = useState<"brands" | "cities">("brands");
  const [addingBrand, setAddingBrand] = useState(false);

  async function run(fn: () => Promise<{ error?: string } | void>) {
    const res = await fn();
    if (res && "error" in res && res.error) return toastErr(res.error);
    router.refresh();
  }

  const heading = "text-sm font-semibold text-ink-muted";

  return (
    <div className="flex flex-col">
      {/* Header */}
      <h1 className="text-[30px] font-bold leading-tight tracking-[-0.02em] text-ink md:text-4xl">
        {t("catalog.title")}
      </h1>
      <p className="mt-1 text-[15px] text-ink-muted">{t("catalog.subtitle")}</p>

      {/* Phone tabs; on desktop both lists show side by side */}
      <div role="tablist" className="mt-5 flex gap-4 border-b border-surface-border lg:hidden">
        {(
          [
            ["brands", t("catalog.statBrands"), companies.length],
            ["cities", t("catalog.cities"), cities.length],
          ] as const
        ).map(([id, label, n]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`-mb-px flex h-10 items-center gap-1.5 border-b-2 px-1 text-sm transition ${
              tab === id ? "border-ink font-semibold text-ink" : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {label}
            <span className="font-normal text-ink-faint">{n}</span>
          </button>
        ))}
      </div>

      <div className="mt-2 grid items-start gap-x-14 gap-y-8 lg:mt-8 lg:grid-cols-[3fr_2fr]">
        {/* Brands, each expanding to its own models. */}
        <section
          aria-label={t("catalog.brands")}
          className={`flex-col ${tab === "brands" ? "flex" : "hidden"} lg:flex`}
        >
          <h2 className={`mb-1 hidden items-baseline gap-2 lg:flex ${heading}`}>
            {t("catalog.brands")}
            <span className="font-normal text-ink-faint">{companies.length}</span>
            <span className="ml-auto font-normal text-ink-faint">
              {models.length} {t("catalog.models")}
            </span>
          </h2>

          {companies.length === 0 && <Empty text={t("catalog.noBrands")} />}
          {companies.map((c) => {
            const own = models.filter((m) => m.company_id === c.id);
            const open = openBrand === c.id;
            return (
              <div key={c.id} className="flex flex-col">
                <div
                  className={`-mx-2 flex items-center gap-1 rounded-md pr-1 transition ${
                    open ? "bg-surface-soft" : "hover:bg-surface-soft"
                  }`}
                >
                  <button
                    onClick={() => setOpenBrand(open ? null : c.id)}
                    aria-expanded={open}
                    className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 px-2 text-left"
                  >
                    <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-md bg-surface-soft text-[11px] font-semibold text-ink-muted">
                      {c.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[15px] text-ink">{c.name}</span>
                    <span className="shrink-0 text-[13px] text-ink-faint">
                      {own.length === 0 ? t("catalog.noModelsShort") : `${own.length} ${t(own.length === 1 ? "catalog.model" : "catalog.models")}`}
                    </span>
                    <ChevronIcon
                      className={`h-4 w-4 shrink-0 text-ink-faint transition-transform ${open ? "rotate-180" : ""}`}
                    />
                  </button>
                  {manager && (
                    <RowActions
                      name={c.name}
                      onRename={(v) => run(() => renameBrand(c.id, v))}
                      onDelete={() =>
                        confirm(t("catalog.confirmDeleteBrand")) && run(() => deleteBrand(c.id))
                      }
                    />
                  )}
                </div>

                {open && (
                  <div className="flex flex-wrap items-center gap-1.5 pb-3 pl-[42px] pt-2">
                    {own.length === 0 && (
                      <p className="mr-1 text-[13px] text-ink-muted">{t("catalog.noModels")}</p>
                    )}
                    {own.map((m) => (
                      <Chip
                        key={m.id}
                        name={m.name}
                        manager={manager}
                        warranty={{
                          months: m.warranty_months,
                          onSave: (v) => run(() => setModelWarranty(m.id, v)),
                        }}
                        onRename={(v) => run(() => renameModel(m.id, v))}
                        onDelete={() =>
                          confirm(t("catalog.confirmDeleteModel")) && run(() => deleteModel(m.id))
                        }
                      />
                    ))}
                    <AddChip
                      label={t("catalog.addModel")}
                      onAdd={(v) => run(() => createModel(c.id, v))}
                    />
                    {own.length > 0 && (
                      <p className="w-full pt-1 text-xs text-ink-faint">{t("catalog.warrantyHint")}</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {addingBrand ? (
            <div className="mt-2">
              <AddField
                placeholder={t("catalog.addBrand")}
                onAdd={(v) => {
                  setAddingBrand(false);
                  run(() => createBrand(v));
                }}
                onCancel={() => setAddingBrand(false)}
              />
            </div>
          ) : (
            <button
              onClick={() => setAddingBrand(true)}
              className="-mx-2 mt-1 flex h-10 items-center gap-2 self-start rounded-md px-2 text-sm text-ink-muted transition hover:bg-surface-soft hover:text-ink"
            >
              <PlusIcon className="h-4 w-4" />
              {t("catalog.addBrand")}
            </button>
          )}
        </section>

        {/* Cities */}
        <section
          aria-label={t("catalog.cities")}
          className={`flex-col gap-3 ${tab === "cities" ? "flex" : "hidden"} pt-3 lg:flex lg:pt-0`}
        >
          <h2 className={`hidden items-baseline gap-2 lg:flex ${heading}`}>
            {t("catalog.cities")}
            <span className="font-normal text-ink-faint">{cities.length}</span>
          </h2>
          <AddField
            alwaysOpen
            placeholder={t("catalog.addCity")}
            onAdd={(v) => run(() => createCity(v))}
          />
          {cities.length === 0 && <Empty text={t("catalog.noCities")} />}
          <div className="flex flex-wrap gap-1.5">
            {cities.map((c) => (
              <Chip
                key={c.id}
                name={c.name}
                manager={manager}
                onRename={(v) => run(() => renameCity(c.id, v))}
                onDelete={() =>
                  confirm(t("catalog.confirmDeleteCity")) && run(() => deleteCity(c.id))
                }
              />
            ))}
          </div>
        </section>
      </div>

      {!manager && <p className="mt-6 text-[13px] text-ink-faint">{t("catalog.readOnlyNote")}</p>}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-1 py-2 text-sm text-ink-muted">{text}</p>;
}

// A catalog entry as a chip: its name, and (for managers) tap to rename or
// delete in place.
function Chip({
  name,
  manager,
  icon,
  warranty,
  onRename,
  onDelete,
}: {
  name: string;
  manager: boolean;
  icon?: React.ReactNode;
  // Models only: factory warranty in months, shown on the chip and edited
  // next to the name.
  warranty?: { months: number | null; onSave: (months: number | null) => void };
  onRename: (name: string) => void;
  onDelete: () => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [months, setMonths] = useState(warranty?.months?.toString() ?? "");

  if (editing) {
    const save = () => {
      if (draft.trim() && draft.trim() !== name) onRename(draft.trim());
      if (warranty) {
        const next = months.trim() === "" ? null : Number(months);
        if (next !== null && !(Number.isInteger(next) && next >= 0 && next <= 120)) {
          toastErr(t("catalog.warrantyInvalid"));
          return;
        }
        if (next !== warranty.months) warranty.onSave(next);
      }
      setEditing(false);
    };
    return (
      <div className="flex items-center gap-1">
        <input
          className="input !h-8 !w-40 !rounded-md !px-3 !py-1 !text-sm"
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
        />
        {warranty && (
          <input
            className="input !h-8 !w-24 !rounded-md !px-3 !py-1 !text-sm"
            inputMode="numeric"
            value={months}
            placeholder={t("catalog.warrantyMonths")}
            aria-label={t("catalog.warrantyMonths")}
            title={t("catalog.warrantyHint")}
            onChange={(e) => setMonths(e.target.value.replace(/\D/g, "").slice(0, 3))}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") setEditing(false);
            }}
          />
        )}
        <button
          onClick={save}
          className="h-8 rounded-md bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
        >
          {t("common.save")}
        </button>
        <button
          onClick={onDelete}
          aria-label={t("common.delete")}
          className="h-8 rounded-md px-2.5 text-xs font-semibold"
          style={{ color: "rgb(var(--tone-stuck-ink))" }}
        >
          {t("common.delete")}
        </button>
        <button
          onClick={() => {
            setDraft(name);
            setMonths(warranty?.months?.toString() ?? "");
            setEditing(false);
          }}
          aria-label="Cancel"
          className="h-8 rounded-md px-2 text-xs text-ink-muted"
        >
          ✕
        </button>
      </div>
    );
  }

  const cls =
    "flex h-8 items-center gap-1.5 rounded bg-surface-soft px-2.5 text-sm text-ink";
  const badge = warranty ? (
    <span
      className={`text-xs ${warranty.months === null ? "text-ink-faint" : "text-ink-muted"}`}
      title={t("catalog.warrantyHint")}
    >
      {warranty.months === null
        ? t("catalog.warrantyNotSet")
        : `${warranty.months} ${t("catalog.warrantyShort")}`}
    </span>
  ) : null;
  return manager ? (
    <button
      onClick={() => {
        setDraft(name);
        setMonths(warranty?.months?.toString() ?? "");
        setEditing(true);
      }}
      title={t("common.edit")}
      className={`${cls} transition hover:bg-surface-border`}
    >
      {icon}
      {name}
      {badge}
    </button>
  ) : (
    <span className={cls}>
      {icon}
      {name}
      {badge}
    </span>
  );
}

function PlusIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true" {...p}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

// Brand-row Edit / Delete (managers).
function RowActions({
  name,
  onRename,
  onDelete,
}: {
  name: string;
  onRename: (name: string) => void;
  onDelete: () => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);

  if (editing) {
    const save = () => {
      if (draft.trim() && draft.trim() !== name) onRename(draft.trim());
      setEditing(false);
    };
    return (
      <div className="flex shrink-0 items-center gap-1">
        <input
          className="input !h-9 !w-32 !rounded-md !px-3 !py-1 !text-sm sm:!w-44"
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
        />
        <button onClick={save} className="h-9 rounded-md bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700">
          {t("common.save")}
        </button>
        <button
          onClick={() => {
            setDraft(name);
            setEditing(false);
          }}
          className="h-9 rounded-md px-2 text-xs text-ink-muted"
          aria-label="Cancel"
        >
          ✕
        </button>
      </div>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <button
        onClick={() => {
          setDraft(name);
          setEditing(true);
        }}
        className="rounded-lg px-2 py-1.5 text-xs font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
      >
        {t("common.edit")}
      </button>
      <button
        onClick={onDelete}
        className="rounded-lg px-2 py-1.5 text-xs font-medium hover:bg-surface-soft hover:underline"
        style={{ color: "rgb(var(--tone-stuck-ink))" }}
      >
        {t("common.delete")}
      </button>
    </div>
  );
}

// Full-width input + Add button (new brand, new city).
function AddField({
  placeholder,
  onAdd,
  onCancel,
  alwaysOpen = false,
}: {
  placeholder: string;
  onAdd: (name: string) => void;
  onCancel?: () => void;
  alwaysOpen?: boolean;
}) {
  const t = useT();
  const [draft, setDraft] = useState("");
  function submit() {
    if (!draft.trim()) return;
    onAdd(draft.trim());
    setDraft("");
  }
  return (
    <div className="flex gap-2">
      <input
        className="input !h-11 min-w-0 flex-1 !rounded-md !py-0"
        value={draft}
        autoFocus={!alwaysOpen}
        placeholder={`${placeholder}…`}
        aria-label={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") onCancel?.();
        }}
      />
      <button
        onClick={submit}
        className="btn-primary h-11 shrink-0 px-4 py-0"
      >
        {t("common.add")}
      </button>
      {onCancel && (
        <button
          onClick={onCancel}
          aria-label="Cancel"
          className="h-11 shrink-0 rounded-md px-2.5 text-ink-muted"
        >
          ✕
        </button>
      )}
    </div>
  );
}

// Dashed "+ Add model" chip that turns into a small field.
function AddChip({ label, onAdd }: { label: string; onAdd: (name: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");

  function submit() {
    if (!draft.trim()) return;
    onAdd(draft.trim());
    setDraft("");
    setOpen(false);
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex h-8 items-center rounded px-2 text-sm text-ink-muted transition hover:bg-surface-border hover:text-ink"
      >
        + {label}
      </button>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <input
        className="input !h-8 !w-40 !rounded-md !px-3 !py-1 !text-sm"
        value={draft}
        autoFocus
        placeholder={label}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") setOpen(false);
        }}
      />
      <button onClick={submit} className="h-8 rounded-md bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700">
        {t("common.add")}
      </button>
      <button
        onClick={() => setOpen(false)}
        aria-label="Cancel"
        className="h-8 rounded-md px-2 text-xs text-ink-muted"
      >
        ✕
      </button>
    </div>
  );
}

function ChevronIcon(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
