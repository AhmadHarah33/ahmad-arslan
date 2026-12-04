"use client";

import { useEffect, useRef, useState } from "react";
import Modal from "@/components/modal";
import DateInput from "@/components/date-input";
import DownloadPdfButton from "@/components/tasks/download-pdf-button";
import SignaturePad, { type SignaturePadHandle } from "./signature-pad";
import ReportDocument, { stamp } from "./report-document";
import { useT } from "@/lib/i18n/provider";
import type { StringKey } from "@/lib/i18n/dictionary";
import { toast, toastErr } from "@/lib/toast";
import { formatDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import { toWebp } from "@/lib/image";
import { signReportPhotos } from "@/lib/report-photos";
import {
  MAX_PHOTOS_PER_FIELD,
  REPORT_PHOTO_BUCKET,
  reportPhotoPaths,
  REPORT_RESULTS,
  RESULT_TONE,
  SIGN_LINK_DAYS,
  TEMPLATE_KINDS,
  reportTitle,
  shortTime,
  visibleFields,
  whatsappNumber,
  type ReportResult,
  type ReportTemplate,
  type ServiceReport,
} from "@/lib/reports";
import {
  createReport,
  createSignLink,
  customerRefuseOnSite,
  customerSignOnSite,
  deleteReport,
  engineerSign,
  listReports,
  saveReport,
  templatesForTask,
  type ReportDraftInput,
} from "@/app/(app)/tasks/report-actions";

// The "Service reports" block in the task window: one report per visit.
export default function TaskReports({
  taskId,
  editable,
  companyName,
}: {
  taskId: string;
  editable: boolean;
  companyName?: string;
}) {
  const t = useT();
  const [reports, setReports] = useState<ServiceReport[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    listReports(taskId).then((res) => {
      if (!alive) return;
      if ("error" in res && res.error) {
        // Table not there yet (migration not applied): stay quiet, show nothing.
        setReports([]);
        return;
      }
      setReports((res as { reports: ServiceReport[] }).reports);
    });
    return () => {
      alive = false;
    };
  }, [taskId]);

  function upsert(r: ServiceReport) {
    setReports((list) => {
      const l = list ?? [];
      return l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [...l, r];
    });
  }

  const [chooser, setChooser] = useState<{
    templates: ReportTemplate[];
    suggested: string | null;
    matching: string[];
  } | null>(null);

  async function openChooser() {
    if (creating) return;
    setCreating(true);
    const res = await templatesForTask(taskId);
    setCreating(false);
    if ("error" in res && res.error) {
      toastErr(res.error);
      return;
    }
    setChooser(res as { templates: ReportTemplate[]; suggested: string | null; matching: string[] });
  }

  async function addNew(templateId: string) {
    if (creating) return;
    setCreating(true);
    const res = await createReport(taskId, templateId);
    setCreating(false);
    setChooser(null);
    if ("error" in res && res.error) {
      toastErr(res.error);
      return;
    }
    const r = (res as { report: ServiceReport }).report;
    upsert(r);
    setOpenId(r.id);
  }

  const open = reports?.find((r) => r.id === openId) ?? null;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-bold text-ink">{t("report.section")}</p>
        {editable && (
          <button
            type="button"
            onClick={openChooser}
            disabled={creating}
            className="text-sm font-semibold text-brand-600 disabled:opacity-60"
          >
            + {t("report.new")}
          </button>
        )}
      </div>

      {reports === null ? (
        <div className="h-12 animate-pulse rounded-xl bg-surface-soft" />
      ) : reports.length === 0 ? (
        <p className="rounded-xl border border-dashed border-surface-border px-3 py-3 text-xs text-ink-faint">
          {t("report.none")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {reports.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setOpenId(r.id)}
                className="flex w-full items-center gap-2.5 rounded-xl border border-surface-border bg-surface px-3 py-2.5 text-left transition hover:border-ink-faint"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-ink">
                    {r.number ?? t("report.draft")} · {formatDate(r.visit_date)}
                  </span>
                  <span className="block truncate text-[11px] text-ink-muted">
                    {reportTitle(r.template)} · {r.engineer_name || "—"}
                  </span>
                </span>
                <StatusChip status={r.status} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {chooser && (
        <Modal title={t("report.pickType")} onClose={() => setChooser(null)}>
          <div className="flex flex-col gap-4 p-4">
            {TEMPLATE_KINDS.map((kind) => {
              const list = chooser.templates
                .filter((x) => x.kind === kind)
                .sort((a, b) => Number(chooser.matching.includes(b.id)) - Number(chooser.matching.includes(a.id)));
              if (list.length === 0) return null;
              return (
                <div key={kind}>
                  <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-ink-faint">
                    {t(`tpl.kind.${kind}` as StringKey)}
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {list.map((x) => (
                      <button
                        key={x.id}
                        type="button"
                        disabled={creating}
                        onClick={() => addNew(x.id)}
                        className={`flex min-h-[48px] w-full items-center gap-2 rounded-xl border-[1.5px] px-3 py-2 text-left text-sm font-semibold text-ink transition disabled:opacity-60 ${
                          x.id === chooser.suggested ? "border-ink" : "border-surface-border hover:border-ink-faint"
                        }`}
                      >
                        <span className="flex-1">{x.name}</span>
                        {chooser.matching.includes(x.id) && (
                          <span className="text-[11px] font-medium text-ink-muted">{t("report.forThisMachine")}</span>
                        )}
                        {x.id === chooser.suggested && (
                          <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] text-ink">
                            {t("report.suggested")}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Modal>
      )}

      {open && (
        <ReportEditor
          report={open}
          editable={editable}
          companyName={companyName}
          onChange={upsert}
          onDeleted={(id) => {
            setReports((l) => (l ?? []).filter((x) => x.id !== id));
            setOpenId(null);
          }}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  );
}

export function StatusChip({ status }: { status: ServiceReport["status"] }) {
  const t = useT();
  const tone =
    status === "signed" ? "done" : status === "refused" ? "stuck" : status === "awaiting_customer" ? "warn" : "neutral";
  return (
    <span
      className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold"
      style={{ background: `rgb(var(--tone-${tone}) / 0.16)`, color: `rgb(var(--tone-${tone}-ink))` }}
    >
      {t(`report.status.${status}` as StringKey)}
    </span>
  );
}

type Step = "form" | "engineerSign" | "view" | "customerSign" | "link";

function ReportEditor({
  report,
  editable,
  companyName,
  onChange,
  onDeleted,
  onClose,
}: {
  report: ServiceReport;
  editable: boolean;
  companyName?: string;
  onChange: (r: ServiceReport) => void;
  onDeleted: (id: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const isDraft = report.status === "draft";
  const [step, setStep] = useState<Step>(isDraft && editable ? "form" : "view");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draft, setDraft] = useState<ReportDraftInput>(() => ({
    visit_date: report.visit_date,
    left_date: report.left_date,
    arrived_at: shortTime(report.arrived_at) || null,
    left_at: shortTime(report.left_at) || null,
    complaint: report.complaint,
    findings: report.findings,
    work_done: report.work_done,
    recommendations: report.recommendations,
    result: report.result,
    checklist: (report.checklist ?? []).filter((c) => c?.label).map((c) => ({ label: c.label, done: !!c.done })),
    answers: { ...(report.answers ?? {}) },
  }));
  const set = <K extends keyof ReportDraftInput>(k: K, v: ReportDraftInput[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const engineerPad = useRef<SignaturePadHandle>(null);
  const customerPad = useRef<SignaturePadHandle>(null);
  const [cust, setCust] = useState({
    name: report.customer_name || report.info?.contact_person || "",
    title: report.customer_title || "",
    comment: "",
    refuse: false,
  });

  const [link, setLink] = useState<string | null>(null);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const photoKey = reportPhotoPaths(report).join("|");
  useEffect(() => {
    if (step !== "view" || !photoKey) return;
    let alive = true;
    signReportPhotos(createClient() as any, photoKey.split("|")).then((m) => alive && setPhotoUrls(m));
    return () => {
      alive = false;
    };
  }, [step, photoKey]);
  const [phone, setPhone] = useState(whatsappNumber(report.info?.contact_info));

  async function run<T extends { error?: string }>(fn: () => Promise<T>, after?: (r: T) => void) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (res && "error" in res && res.error) {
        setError(res.error);
        return;
      }
      after?.(res);
    } catch {
      setError(t("report.failed"));
    } finally {
      setBusy(false);
    }
  }

  const saveDraft = () =>
    run(
      () => saveReport(report.id, draft),
      (res: any) => {
        onChange(res.report);
        toast(t("report.saved"), "success");
      }
    );

  function goSign() {
    if (!draft.work_done.trim()) {
      setError(t("report.needWorkDone"));
      return;
    }
    setError(null);
    setStep("engineerSign");
  }

  function signEngineer() {
    const sig = engineerPad.current?.toDataUrl();
    if (!sig) {
      setError(t("report.drawSignature"));
      return;
    }
    run(
      () => engineerSign(report.id, draft, sig),
      (res: any) => {
        onChange(res.report);
        setStep("view");
        toast(`${res.report.number} — ${t("report.issued")}`, "success");
      }
    );
  }

  function signCustomer() {
    if (cust.refuse) {
      run(
        () => customerRefuseOnSite(report.id, { name: cust.name, comment: cust.comment }),
        (res: any) => {
          onChange(res.report);
          setStep("view");
        }
      );
      return;
    }
    const sig = customerPad.current?.toDataUrl();
    if (!sig) {
      setError(t("report.drawSignature"));
      return;
    }
    run(
      () => customerSignOnSite(report.id, { ...cust, signature: sig }),
      (res: any) => {
        onChange(res.report);
        setStep("view");
        toast(t("report.customerSigned"), "success");
      }
    );
  }

  function makeLink() {
    run(
      () => createSignLink(report.id),
      (res: any) => {
        onChange(res.report);
        setLink(`${window.location.origin}/sign/${res.token}`);
      }
    );
  }

  function remove() {
    if (!confirm(t("report.confirmDelete"))) return;
    run(
      () => deleteReport(report.id),
      () => onDeleted(report.id)
    );
  }

  const message = link
    ? `Merhaba,${report.info?.customer ? ` ${report.info.customer} için` : ""} ${formatDate(
        report.visit_date
      )} tarihli servis raporumuz (${report.number}) hazır. Lütfen inceleyip imzalayın: ${link}\n\nMars Med Dent Teknik Servis`
    : "";

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(message);
      toast(t("report.copied"), "success");
    } catch {
      toastErr(t("report.copyFailed"));
    }
  }

  // ---------- footer ----------
  const btn = "h-12 rounded-[14px] px-5 text-sm font-semibold transition disabled:opacity-50";
  const primary = `${btn} bg-ink text-surface hover:opacity-90`;
  const secondary = `${btn} bg-surface-soft text-ink hover:opacity-80`;

  let footer: React.ReactNode = null;
  if (step === "form") {
    footer = (
      <div className="flex flex-wrap items-center gap-2">
        <button
          className={`${btn} border-[1.5px]`}
          style={{ borderColor: "rgb(var(--tone-stuck) / var(--tone-ring))", color: "rgb(var(--tone-stuck-ink))" }}
          onClick={remove}
          disabled={busy}
        >
          {t("common.delete")}
        </button>
        <span className="flex-1" />
        <button className={secondary} onClick={saveDraft} disabled={busy}>
          {busy ? t("common.saving") : t("report.saveDraft")}
        </button>
        <button className={primary} onClick={goSign} disabled={busy}>
          {t("report.signAndIssue")} →
        </button>
      </div>
    );
  } else if (step === "engineerSign") {
    footer = (
      <div className="flex gap-2">
        <button className={secondary} onClick={() => setStep("form")} disabled={busy}>
          ← {t("report.back")}
        </button>
        <span className="flex-1" />
        <button className={primary} onClick={signEngineer} disabled={busy}>
          {busy ? t("common.saving") : t("report.signIssueConfirm")}
        </button>
      </div>
    );
  } else if (step === "customerSign") {
    footer = (
      <div className="flex gap-2">
        <button className={secondary} onClick={() => setStep("view")} disabled={busy}>
          ← {t("report.back")}
        </button>
        <span className="flex-1" />
        <button className={primary} onClick={signCustomer} disabled={busy}>
          {busy ? t("common.saving") : cust.refuse ? t("report.saveRefusal") : t("report.customerSignConfirm")}
        </button>
      </div>
    );
  } else if (step === "link") {
    footer = (
      <div className="flex gap-2">
        <button className={secondary} onClick={() => setStep("view")} disabled={busy}>
          ← {t("report.back")}
        </button>
      </div>
    );
  } else {
    footer = (
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={`/print/report/${report.id}`}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium text-ink-muted underline-offset-2 hover:underline"
        >
          {t("task.previewReport")}
        </a>
        {report.number && (
          <DownloadPdfButton taskId={report.task_id} url={`/api/reports/${report.id}/pdf`} label="PDF" />
        )}
        <span className="flex-1" />
        {report.status === "awaiting_customer" && editable && (
          <>
            <button className={secondary} onClick={() => setStep("link")} disabled={busy}>
              {t("report.sendLink")}
            </button>
            <button className={primary} onClick={() => setStep("customerSign")} disabled={busy}>
              {t("report.customerSignNow")}
            </button>
          </>
        )}
        {report.status !== "awaiting_customer" && (
          <button className={secondary} onClick={onClose}>
            {t("common.close")}
          </button>
        )}
      </div>
    );
  }

  const title = `${reportTitle(report.template)}${report.number ? ` ${report.number}` : ""}`;

  return (
    <Modal title={title} onClose={onClose} footer={footer} wide>
      <div className="flex flex-col gap-4 p-4 md:p-6">
        {step === "form" && <ReportForm report={report} draft={draft} set={set} />}

        {step === "engineerSign" && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ink-muted">{t("report.engineerSignHint")}</p>
            <SignaturePad ref={engineerPad} clearLabel={t("report.clear")} hint={t("report.signHere")} />
            <p className="text-xs text-ink-faint">{t("report.lockWarning")}</p>
          </div>
        )}

        {step === "view" && (
          <>
            {report.status === "awaiting_customer" && (
              <p
                className="rounded-xl px-3 py-2.5 text-xs"
                style={{ background: "rgb(var(--tone-warn) / 0.16)", color: "rgb(var(--tone-warn-ink))" }}
              >
                {report.link_sent_at
                  ? `${t("report.linkSentAt")} ${stamp(report.link_sent_at)} · ${t("report.validUntil")} ${stamp(
                      report.sign_token_expires_at
                    )}`
                  : t("report.waitingCustomer")}
              </p>
            )}
            <div className="overflow-hidden rounded-2xl border border-surface-border bg-white p-4 md:p-6">
              <ReportDocument report={report} companyName={companyName || "Mars Med Dent"} photoUrls={photoUrls} />
            </div>
          </>
        )}

        {step === "customerSign" && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ink-muted">{t("report.customerSignHint")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label">{t("report.customerName")} *</label>
                <input className="input" value={cust.name} onChange={(e) => setCust({ ...cust, name: e.target.value })} />
              </div>
              {!cust.refuse && (
                <div>
                  <label className="label">{t("report.customerTitle")}</label>
                  <input
                    className="input"
                    value={cust.title}
                    onChange={(e) => setCust({ ...cust, title: e.target.value })}
                  />
                </div>
              )}
            </div>
            <div>
              <label className="label">
                {cust.refuse ? `${t("report.refuseReason")} *` : t("report.customerComment")}
              </label>
              <textarea
                className="input min-h-[70px] py-2"
                value={cust.comment}
                onChange={(e) => setCust({ ...cust, comment: e.target.value })}
              />
            </div>
            {!cust.refuse && (
              <SignaturePad ref={customerPad} clearLabel={t("report.clear")} hint={t("report.customerSignHere")} />
            )}
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              <input
                type="checkbox"
                checked={cust.refuse}
                onChange={(e) => setCust({ ...cust, refuse: e.target.checked })}
              />
              {t("report.customerRefuses")}
            </label>
          </div>
        )}

        {step === "link" && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ink-muted">
              {t("report.linkHint").replace("{days}", String(SIGN_LINK_DAYS))}
            </p>
            {!link ? (
              <button className={primary} onClick={makeLink} disabled={busy}>
                {busy ? t("common.saving") : report.link_sent_at ? t("report.makeNewLink") : t("report.makeLink")}
              </button>
            ) : (
              <>
                <div>
                  <label className="label">{t("report.whatsappNumber")}</label>
                  <input
                    className="input"
                    inputMode="tel"
                    value={phone}
                    placeholder="905xxxxxxxxx"
                    onChange={(e) => setPhone(e.target.value.replace(/[^\d]/g, ""))}
                  />
                </div>
                <p className="whitespace-pre-wrap break-all rounded-xl bg-surface-soft p-3 text-xs text-ink-muted">
                  {message}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <a
                    className={`${btn} flex items-center justify-center bg-[#25D366] text-white hover:opacity-90`}
                    href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("report.openWhatsapp")}
                  </a>
                  <button className={secondary} onClick={copyLink}>
                    {t("report.copyMessage")}
                  </button>
                </div>
                <p className="text-xs text-ink-faint">{t("report.linkNotify")}</p>
              </>
            )}
          </div>
        )}

        {error && <p className="alert-error">{error}</p>}
      </div>
    </Modal>
  );
}

function ReportForm({
  report,
  draft,
  set,
}: {
  report: ServiceReport;
  draft: ReportDraftInput;
  set: <K extends keyof ReportDraftInput>(k: K, v: ReportDraftInput[K]) => void;
}) {
  const t = useT();
  const info = report.info ?? {};
  const machine = [info.brand, info.model].filter(Boolean).join(" ");

  return (
    <>
      <div className="rounded-2xl bg-surface-soft p-3 text-xs text-ink-muted">
        <p className="text-sm font-semibold text-ink">{info.customer || t("task.noCustomer")}</p>
        <p>
          {[machine, info.serial && `SN ${info.serial}`, info.city].filter(Boolean).join(" · ") || "—"}
        </p>
        <p className="mt-1 text-ink-faint">{t("report.infoHint")}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">{t("report.arrived")}</label>
          <div className="grid grid-cols-[minmax(0,1fr)_104px] gap-2">
            <DateInput
              className="input"
              value={draft.visit_date}
              onChange={(e) => {
                const v = e.target.value;
                set("visit_date", v);
                if (draft.left_date && v && draft.left_date <= v) set("left_date", null);
              }}
            />
            <input
              type="time"
              className="input min-w-0 px-2"
              value={draft.arrived_at ?? ""}
              onChange={(e) => set("arrived_at", e.target.value || null)}
            />
          </div>
        </div>
        <div>
          <label className="label">{t("report.left")}</label>
          <div className="grid grid-cols-[minmax(0,1fr)_104px] gap-2">
            <DateInput
              className="input"
              value={draft.left_date ?? draft.visit_date}
              min={draft.visit_date}
              onChange={(e) => {
                const v = e.target.value;
                set("left_date", v && v > draft.visit_date ? v : null);
              }}
            />
            <input
              type="time"
              className="input min-w-0 px-2"
              value={draft.left_at ?? ""}
              onChange={(e) => set("left_at", e.target.value || null)}
            />
          </div>
        </div>
      </div>

      {visibleFields(report.template).map((f) => {
        if (f.id === "result") {
          return (
            <div key={f.id}>
              <label className="label">{f.label}</label>
              <div className="flex flex-wrap gap-1.5">
                {REPORT_RESULTS.map((r: ReportResult) => {
                  const on = draft.result === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => set("result", r)}
                      aria-pressed={on}
                      className={`flex h-9 items-center gap-1.5 rounded-full border-[1.5px] bg-surface px-3 text-xs font-semibold text-ink transition ${
                        on ? "border-ink" : "border-surface-border hover:border-ink-faint"
                      }`}
                    >
                      <span
                        className="h-[7px] w-[7px] rounded-full"
                        style={{ background: `rgb(var(--tone-${RESULT_TONE[r]}))` }}
                      />
                      {t(`report.result.${r}` as StringKey)}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        }
        if (f.type === "builtin") {
          const key = f.id as "complaint" | "findings" | "work_done" | "recommendations";
          return (
            <Area
              key={f.id}
              label={key === "work_done" ? `${f.label} *` : f.label}
              value={draft[key]}
              onChange={(v) => set(key, v)}
            />
          );
        }
        const value = draft.answers[f.id];
        const answer = (v: string | boolean | string[] | undefined) => {
          const next = { ...draft.answers };
          if (v === undefined || v === "") delete next[f.id];
          else next[f.id] = v;
          set("answers", next);
        };
        if (f.type === "photos") {
          return (
            <PhotoField
              key={f.id}
              reportId={report.id}
              label={f.label}
              paths={Array.isArray(value) ? value : []}
              onChange={(paths) => answer(paths.length ? (paths as any) : undefined)}
            />
          );
        }
        if (f.type === "text") {
          return <Area key={f.id} label={f.label} value={typeof value === "string" ? value : ""} onChange={answer} small />;
        }
        if (f.type === "yesno") {
          return (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-ink">{f.label}</span>
              <div className="seg">
                {([true, false] as const).map((b) => (
                  <button
                    key={String(b)}
                    type="button"
                    aria-pressed={value === b}
                    className={`seg-btn ${value === b ? "seg-btn-on" : ""}`}
                    onClick={() => answer(value === b ? undefined : b)}
                  >
                    {b ? t("report.yes") : t("report.no")}
                  </button>
                ))}
              </div>
            </div>
          );
        }
        if (f.type === "number") {
          return (
            <div key={f.id}>
              <label className="label">{f.label}</label>
              <div className="flex items-center gap-2">
                <input
                  className="input max-w-[180px]"
                  inputMode="decimal"
                  value={typeof value === "string" ? value : ""}
                  maxLength={30}
                  onChange={(e) => answer(e.target.value.replace(/[^\d.,\-]/g, ""))}
                />
                {f.unit && <span className="text-sm text-ink-muted">{f.unit}</span>}
              </div>
            </div>
          );
        }
        return (
          <div key={f.id}>
            <label className="label">{f.label}</label>
            <select
              className="input"
              value={typeof value === "string" ? value : ""}
              onChange={(e) => answer(e.target.value)}
            >
              <option value="">{t("report.choose")}</option>
              {(f.options ?? []).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
        );
      })}

      {draft.checklist.length > 0 && (
        <div>
          <label className="label">{t("report.checks")}</label>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {draft.checklist.map((c, i) => (
              <label
                key={i}
                className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-surface-border bg-surface px-3 py-2 text-sm text-ink"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0"
                  checked={c.done}
                  onChange={(e) =>
                    set(
                      "checklist",
                      draft.checklist.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x))
                    )
                  }
                />
                {c.label}
              </label>
            ))}
          </div>
        </div>
      )}

      <p className="text-xs text-ink-faint">{t("report.partsHint")}</p>
    </>
  );
}

// Photos for one template field: take or pick pictures, see them as
// thumbnails, take one off again. Uploaded straight to the report's folder;
// they become part of the report when the draft is saved.
function PhotoField({
  reportId,
  label,
  paths,
  onChange,
}: {
  reportId: string;
  label: string;
  paths: string[];
  onChange: (paths: string[]) => void;
}) {
  const t = useT();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const missing = paths.filter((p) => !urls[p]).join("|");

  useEffect(() => {
    if (!missing) return;
    let alive = true;
    signReportPhotos(createClient() as any, missing.split("|")).then(
      (m) => alive && setUrls((u) => ({ ...u, ...m }))
    );
    return () => {
      alive = false;
    };
  }, [missing]);

  async function add(files: FileList | null) {
    const list = Array.from(files ?? []).slice(0, MAX_PHOTOS_PER_FIELD - paths.length);
    if (list.length === 0) {
      if (files?.length) toastErr(t("report.photosMax").replace("{n}", String(MAX_PHOTOS_PER_FIELD)));
      return;
    }
    setUploading((n) => n + list.length);
    const supabase = createClient();
    const added: string[] = [];
    for (const original of list) {
      try {
        const file = await toWebp(original, 1600);
        const ext = file.type === "image/webp" ? "webp" : file.type === "image/png" ? "png" : "jpg";
        const path = `${reportId}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage
          .from(REPORT_PHOTO_BUCKET)
          .upload(path, file, { contentType: file.type || "image/jpeg", upsert: false });
        if (error) throw error;
        added.push(path);
        setUrls((u) => ({ ...u, [path]: URL.createObjectURL(file) }));
      } catch {
        toastErr(t("report.photoFailed"));
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (added.length) onChange([...paths, ...added]);
  }

  return (
    <div>
      <label className="label">{label}</label>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {paths.map((p) => (
          <div key={p} className="relative aspect-square overflow-hidden rounded-xl border border-surface-border bg-surface-soft">
            {urls[p] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={urls[p]} alt="" className="h-full w-full object-cover" />
            )}
            <button
              type="button"
              aria-label={t("report.removePhoto")}
              onClick={() => onChange(paths.filter((x) => x !== p))}
              className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-sm text-white"
            >
              ×
            </button>
          </div>
        ))}
        {Array.from({ length: uploading }).map((_, i) => (
          <div key={`u${i}`} className="aspect-square animate-pulse rounded-xl bg-surface-soft" />
        ))}
        {paths.length + uploading < MAX_PHOTOS_PER_FIELD && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-[1.5px] border-dashed border-surface-border text-ink-muted transition hover:border-ink-faint hover:text-ink"
          >
            <span className="text-2xl leading-none">+</span>
            <span className="text-[11px] font-semibold">{t("report.addPhoto")}</span>
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function Area({
  label,
  value,
  onChange,
  small,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  small?: boolean;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <textarea
        className={`input ${small ? "min-h-[52px]" : "min-h-[84px]"} py-2.5 leading-relaxed`}
        value={value}
        maxLength={5000}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
