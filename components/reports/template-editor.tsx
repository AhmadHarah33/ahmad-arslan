"use client";

import { useMemo, useState } from "react";
import { useT } from "@/lib/i18n/provider";
import type { StringKey } from "@/lib/i18n/dictionary";
import { toast, toastErr } from "@/lib/toast";
import ReportDocument from "./report-document";
import {
  CUSTOM_FIELD_TYPES,
  KIND_VISIT,
  MODEL_KINDS,
  SECTION_PREFIX,
  TEMPLATE_KINDS,
  isSection,
  sectionTitle,
  type CustomFieldType,
  type ReportTemplate,
  type ServiceReport,
  type TemplateField,
  type TemplateKind,
} from "@/lib/reports";
import { deleteTemplate, saveTemplate, type TemplateInput } from "@/app/(app)/report-templates/actions";

type Model = { id: string; name: string; brand: string };

const newId = () => "f_" + Math.random().toString(36).slice(2, 8);

function toInput(t: ReportTemplate): TemplateInput {
  return {
    kind: t.kind,
    name: t.name,
    fields: t.fields.map((f) => ({ ...f, options: f.options ? [...f.options] : undefined })),
    checklist: [...t.checklist],
    model_ids: [...(t.model_ids ?? [])],
  };
}

function blank(kind: TemplateKind, name: string): TemplateInput {
  if (kind === "training") {
    return {
      kind,
      name,
      fields: [
        { id: "complaint", type: "builtin", label: "Müşteri şikayeti", hidden: true },
        { id: "findings", type: "builtin", label: "Tespit", hidden: true },
        { id: newId(), type: "people", label: "Eğitim alan kişiler" },
        { id: "work_done", type: "builtin", label: "Eğitim özeti" },
        { id: "result", type: "builtin", label: "Sonuç", hidden: true },
        { id: "recommendations", type: "builtin", label: "Notlar" },
      ],
      checklist: [],
      model_ids: [],
    };
  }
  return {
    kind,
    name,
    fields: [
      { id: "complaint", type: "builtin", label: "Müşteri şikayeti", hidden: kind !== "repair" },
      { id: "findings", type: "builtin", label: "Tespit (Teşhis)" },
      { id: "work_done", type: "builtin", label: "Yapılan işlem" },
      { id: "result", type: "builtin", label: "Sonuç", hidden: kind === "installation" },
      { id: "recommendations", type: "builtin", label: "Öneriler / notlar" },
    ],
    checklist: [],
    model_ids: [],
  };
}

// Head only: the report templates. Left: the templates by type. Right: the one
// being edited, with a live preview of the printed report.
export default function TemplateEditor({ initial, models }: { initial: ReportTemplate[]; models: Model[] }) {
  const t = useT();
  const [templates, setTemplates] = useState(initial);
  const [selectedId, setSelectedId] = useState<string | null>(initial[0]?.id ?? null);
  const [draft, setDraft] = useState<TemplateInput | null>(initial[0] ? toInput(initial[0]) : null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);

  const modelName = useMemo(() => new Map(models.map((m) => [m.id, `${m.brand} ${m.name}`.trim()])), [models]);

  function pick(tpl: ReportTemplate | null, input?: TemplateInput) {
    if (dirty && !confirm(t("tpl.discard"))) return;
    setSelectedId(tpl?.id ?? null);
    setDraft(input ?? (tpl ? toInput(tpl) : null));
    setDirty(!!input);
    setPreview(false);
  }

  function edit(change: Partial<TemplateInput>) {
    setDraft((d) => (d ? { ...d, ...change } : d));
    setDirty(true);
  }

  function setField(i: number, change: Partial<TemplateField>) {
    if (!draft) return;
    edit({ fields: draft.fields.map((f, j) => (j === i ? { ...f, ...change } : f)) });
  }

  function move<T>(list: T[], i: number, by: number): T[] {
    const j = i + by;
    if (j < 0 || j >= list.length) return list;
    const out = [...list];
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  }

  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    const res = await saveTemplate(selectedId, draft);
    setBusy(false);
    if ("error" in res && res.error) {
      toastErr(res.error);
      return;
    }
    const saved = (res as { template: ReportTemplate }).template;
    setTemplates((l) => (l.some((x) => x.id === saved.id) ? l.map((x) => (x.id === saved.id ? saved : x)) : [...l, saved]));
    setSelectedId(saved.id);
    setDraft(toInput(saved));
    setDirty(false);
    toast(t("tpl.saved"), "success");
  }

  async function remove() {
    if (!selectedId || busy || !confirm(t("tpl.confirmDelete"))) return;
    setBusy(true);
    const res = await deleteTemplate(selectedId);
    setBusy(false);
    if ("error" in res && res.error) {
      toastErr(res.error);
      return;
    }
    const rest = templates.filter((x) => x.id !== selectedId);
    setTemplates(rest);
    setDirty(false);
    setSelectedId(rest[0]?.id ?? null);
    setDraft(rest[0] ? toInput(rest[0]) : null);
  }

  function duplicate() {
    if (!draft) return;
    pick(null, { ...draft, name: `${draft.name} ${t("tpl.copyOf")}`, model_ids: [] });
  }

  const sample: ServiceReport | null = draft
    ? {
        id: "preview",
        task_id: "",
        number: "SR-0000-0000",
        status: "draft",
        visit_date: new Date().toISOString().slice(0, 10),
        left_date: null,
        arrived_at: "10:00",
        left_at: "11:30",
        visit_type: KIND_VISIT[draft.kind],
        complaint: "…",
        findings: "…",
        work_done: "…",
        recommendations: "…",
        result: "fixed",
        checklist: draft.checklist.map((label, i) => ({ label, done: !isSection(label) && i % 3 !== 2 })),
        template_id: null,
        template: { kind: draft.kind, name: draft.name, fields: draft.fields, checklist: draft.checklist },
        answers: Object.fromEntries(
          draft.fields
            .filter((f) => f.type !== "builtin")
            .map((f) => [
              f.id,
              f.type === "yesno"
                ? true
                : f.type === "choice"
                ? f.options?.[0] ?? ""
                : f.type === "number"
                ? "0"
                : f.type === "photos"
                ? ["preview/1", "preview/2", "preview/3"]
                : f.type === "people"
                ? ["Ali Yılmaz\tTeknisyen", "Ayşe Demir\tLaboratuvar sorumlusu"]
                : "…",
            ])
        ),
        info: { customer: "Örnek Klinik", contact_person: "Dr. Örnek", city: "İstanbul", brand: "Marka", model: "Model", serial: "123456" },
        parts: [],
        engineer_id: null,
        engineer_name: "",
        engineer_signature: null,
        engineer_signed_at: null,
        engineers: [],
        cancel_reason: "",
        cancelled_at: null,
        customer_name: "",
        customer_title: "",
        customer_signature: null,
        customer_signed_at: null,
        customer_sign_method: null,
        customer_comment: "",
        sign_token_expires_at: null,
        link_sent_at: null,
        created_at: "",
        updated_at: "",
      }
    : null;

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">{t("tpl.title")}</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-muted">{t("tpl.subtitle")}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* ---------- list ---------- */}
        <aside className="flex flex-col gap-4">
          {TEMPLATE_KINDS.map((kind) => (
            <div key={kind} className="card p-3">
              <div className="mb-2 flex items-center justify-between px-1">
                <p className="text-sm font-bold text-ink">{t(`tpl.kind.${kind}` as StringKey)}</p>
                <button
                  type="button"
                  className="text-sm font-semibold text-brand-600"
                  onClick={() => pick(null, blank(kind, t(`tpl.kind.${kind}` as StringKey)))}
                >
                  + {t("tpl.new")}
                </button>
              </div>
              <ul className="flex flex-col gap-1">
                {templates
                  .filter((x) => x.kind === kind)
                  .map((x) => (
                    <li key={x.id}>
                      <button
                        type="button"
                        onClick={() => pick(x)}
                        className={`w-full rounded-xl px-3 py-2 text-left text-sm transition ${
                          x.id === selectedId ? "bg-surface-soft font-semibold text-ink" : "text-ink-muted hover:bg-surface-soft"
                        }`}
                      >
                        <span className="block truncate">{x.name}</span>
                        {MODEL_KINDS.includes(kind) && (
                          <span className="block truncate text-[11px] font-normal text-ink-faint">
                            {x.model_ids?.length
                              ? x.model_ids.map((id) => modelName.get(id) ?? "?").join(", ")
                              : t("tpl.general")}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </aside>

        {/* ---------- editor ---------- */}
        {draft ? (
          <section className="card flex min-w-0 flex-col gap-5 p-4 md:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-surface-soft px-3 py-1 text-xs font-semibold text-ink-muted">
                {t(`tpl.kind.${draft.kind}` as StringKey)}
              </span>
              {!selectedId && <span className="text-xs font-semibold text-brand-600">{t("tpl.new")}</span>}
              {dirty && <span className="text-xs text-ink-faint">{t("tpl.unsaved")}</span>}
              <span className="flex-1" />
              <div className="seg">
                <button type="button" className={`seg-btn ${!preview ? "seg-btn-on" : ""}`} onClick={() => setPreview(false)}>
                  {t("tpl.edit")}
                </button>
                <button type="button" className={`seg-btn ${preview ? "seg-btn-on" : ""}`} onClick={() => setPreview(true)}>
                  {t("tpl.preview")}
                </button>
              </div>
            </div>

            {preview && sample ? (
              <div className="overflow-hidden rounded-2xl border border-surface-border bg-white p-4 md:p-6">
                <ReportDocument report={sample} companyName="Mars Med Dent" />
              </div>
            ) : (
              <>
                <div>
                  <label className="label">{t("tpl.name")}</label>
                  <input className="input" value={draft.name} maxLength={120} onChange={(e) => edit({ name: e.target.value })} />
                </div>

                {MODEL_KINDS.includes(draft.kind) && (
                  <ModelPicker
                    models={models}
                    selected={draft.model_ids}
                    onChange={(model_ids) => edit({ model_ids })}
                  />
                )}

                {/* fields */}
                <div>
                  <p className="label">{t("tpl.fields")}</p>
                  <p className="mb-2 text-xs text-ink-faint">{t("tpl.fieldsHint")}</p>
                  <ul className="flex flex-col gap-1.5">
                    {draft.fields.map((f, i) => (
                      <li
                        key={f.id}
                        className={`rounded-xl border border-surface-border bg-surface p-2 ${f.hidden ? "opacity-55" : ""}`}
                      >
                        <div className="flex items-center gap-1.5">
                          <MoveButtons
                            onUp={() => edit({ fields: move(draft.fields, i, -1) })}
                            onDown={() => edit({ fields: move(draft.fields, i, 1) })}
                          />
                          <input
                            className="input h-10 min-w-0 flex-1 py-1.5"
                            value={f.label}
                            maxLength={120}
                            onChange={(e) => setField(i, { label: e.target.value })}
                          />
                          <span className="hidden shrink-0 rounded-full bg-surface-soft px-2 py-0.5 text-[11px] text-ink-muted sm:inline">
                            {t(`tpl.type.${f.type}` as StringKey)}
                          </span>
                          {f.type === "builtin" ? (
                            f.id === "work_done" ? (
                              <span className="w-16 shrink-0 text-center text-[11px] text-ink-faint">{t("tpl.always")}</span>
                            ) : (
                              <button
                                type="button"
                                className="w-16 shrink-0 rounded-lg py-1.5 text-xs font-semibold text-ink-muted hover:bg-surface-soft"
                                onClick={() => setField(i, { hidden: !f.hidden })}
                              >
                                {f.hidden ? t("tpl.show") : t("tpl.hide")}
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              aria-label={t("tpl.remove")}
                              className="w-16 shrink-0 rounded-lg py-1.5 text-xs font-semibold hover:bg-surface-soft"
                              style={{ color: "rgb(var(--tone-stuck-ink))" }}
                              onClick={() => edit({ fields: draft.fields.filter((_, j) => j !== i) })}
                            >
                              {t("tpl.remove")}
                            </button>
                          )}
                        </div>
                        {f.type === "number" && (
                          <div className="mt-1.5 flex items-center gap-2 pl-[70px]">
                            <label className="text-xs text-ink-muted">{t("tpl.unit")}</label>
                            <input
                              className="input h-9 w-28 py-1"
                              value={f.unit ?? ""}
                              maxLength={20}
                              placeholder="bar, °C, V…"
                              onChange={(e) => setField(i, { unit: e.target.value })}
                            />
                          </div>
                        )}
                        {f.type === "choice" && (
                          <div className="mt-1.5 pl-[70px]">
                            <input
                              className="input h-9 py-1"
                              value={(f.options ?? []).join(", ")}
                              placeholder={t("tpl.options")}
                              onChange={(e) => setField(i, { options: e.target.value.split(",").map((o) => o.trimStart()) })}
                            />
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-ink-muted">{t("tpl.addField")}</span>
                    {CUSTOM_FIELD_TYPES.map((type: CustomFieldType) => (
                      <button
                        key={type}
                        type="button"
                        className="rounded-full border border-surface-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-soft"
                        onClick={() =>
                          edit({
                            fields: [
                              ...draft.fields,
                              {
                                id: newId(),
                                type,
                                label: "",
                                ...(type === "choice" ? { options: [] } : {}),
                              },
                            ],
                          })
                        }
                      >
                        + {t(`tpl.type.${type}` as StringKey)}
                      </button>
                    ))}
                  </div>
                </div>

                {/* checklist */}
                <div>
                  <p className="label">{t("tpl.checklist")}</p>
                  <p className="mb-2 text-xs text-ink-faint">{t("tpl.checklistHint")}</p>
                  <ul className="flex flex-col gap-1.5">
                    {draft.checklist.map((c, i) => {
                      const section = isSection(c);
                      return (
                      <li key={i} className={`flex items-center gap-1.5 ${section && i > 0 ? "mt-3" : ""}`}>
                        <MoveButtons
                          onUp={() => edit({ checklist: move(draft.checklist, i, -1) })}
                          onDown={() => edit({ checklist: move(draft.checklist, i, 1) })}
                        />
                        {section && (
                          <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-ink">
                            {t("tpl.section")}
                          </span>
                        )}
                        <input
                          className={`input h-10 min-w-0 flex-1 py-1.5 ${section ? "font-bold" : ""}`}
                          value={section ? sectionTitle(c) : c}
                          maxLength={160}
                          placeholder={section ? t("tpl.sectionPlaceholder") : undefined}
                          autoFocus={(c === "" || c === SECTION_PREFIX) && i === draft.checklist.length - 1}
                          onChange={(e) =>
                            edit({
                              checklist: draft.checklist.map((x, j) =>
                                j === i ? (section ? SECTION_PREFIX + e.target.value.trimStart() : e.target.value.replace(/^## /, "")) : x
                              ),
                            })
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              const next = [...draft.checklist];
                              next.splice(i + 1, 0, "");
                              edit({ checklist: next });
                            }
                          }}
                        />
                        <button
                          type="button"
                          aria-label={t("tpl.remove")}
                          className="h-10 w-10 shrink-0 rounded-lg text-lg text-ink-faint hover:bg-surface-soft hover:text-ink"
                          onClick={() => edit({ checklist: draft.checklist.filter((_, j) => j !== i) })}
                        >
                          ×
                        </button>
                      </li>
                      );
                    })}
                  </ul>
                  <div className="mt-2 flex flex-wrap gap-4">
                    <button
                      type="button"
                      className="text-sm font-semibold text-brand-600"
                      onClick={() => edit({ checklist: [...draft.checklist, ""] })}
                    >
                      + {t("tpl.addItem")}
                    </button>
                    <button
                      type="button"
                      className="text-sm font-semibold text-brand-600"
                      onClick={() => edit({ checklist: [...draft.checklist, SECTION_PREFIX] })}
                    >
                      + {t("tpl.addSection")}
                    </button>
                  </div>
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-surface-border pt-4">
              {selectedId && (
                <button type="button" className="btn-danger" onClick={remove} disabled={busy}>
                  {t("common.delete")}
                </button>
              )}
              {selectedId && (
                <button type="button" className="btn-ghost" onClick={duplicate} disabled={busy}>
                  {t("tpl.duplicate")}
                </button>
              )}
              <span className="flex-1" />
              <button type="button" className="btn-primary" onClick={save} disabled={busy || (!dirty && !!selectedId)}>
                {busy ? t("common.saving") : t("tpl.save")}
              </button>
            </div>
          </section>
        ) : (
          <section className="card p-6 text-sm text-ink-faint">{t("tpl.pick")}</section>
        )}
      </div>
    </div>
  );
}

function MoveButtons({ onUp, onDown }: { onUp: () => void; onDown: () => void }) {
  const t = useT();
  const cls = "flex h-5 w-7 items-center justify-center rounded text-[10px] text-ink-faint hover:bg-surface-soft hover:text-ink";
  return (
    <span className="flex shrink-0 flex-col">
      <button type="button" aria-label={t("tpl.up")} className={cls} onClick={onUp}>
        ▲
      </button>
      <button type="button" aria-label={t("tpl.down")} className={cls} onClick={onDown}>
        ▼
      </button>
    </span>
  );
}

function ModelPicker({
  models,
  selected,
  onChange,
}: {
  models: Model[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const t = useT();
  const [q, setQ] = useState("");
  const query = q.trim().toLocaleLowerCase("tr");
  const shown = models
    .filter((m) => !query || `${m.brand} ${m.name}`.toLocaleLowerCase("tr").includes(query))
    .sort((a, b) => a.brand.localeCompare(b.brand, "tr") || a.name.localeCompare(b.name, "tr"));
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <div>
      <p className="label">{t("tpl.machines")}</p>
      <p className="mb-2 text-xs text-ink-faint">{t("tpl.machinesHint")}</p>
      {selected.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selected.map((id) => {
            const m = models.find((x) => x.id === id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => toggle(id)}
                className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-ink"
              >
                {m ? `${m.brand} ${m.name}` : "?"} ×
              </button>
            );
          })}
        </div>
      )}
      <input className="input mb-1.5" value={q} placeholder={t("tpl.searchModels")} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-52 overflow-y-auto rounded-xl border border-surface-border bg-surface">
        {shown.map((m) => (
          <label key={m.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm text-ink hover:bg-surface-soft">
            <input type="checkbox" checked={selected.includes(m.id)} onChange={() => toggle(m.id)} />
            <span className="text-ink-muted">{m.brand}</span>
            <span>{m.name}</span>
          </label>
        ))}
        {shown.length === 0 && <p className="px-3 py-2 text-sm text-ink-faint">—</p>}
      </div>
    </div>
  );
}
