"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
  MAX_PEOPLE,
  engineerNames,
  isSection,
  personRow,
  personValue,
  sectionTitle,
  reportEngineers,
  reportTitle,
  shortTime,
  visibleFields,
  whatsappNumber,
  type ReportResult,
  type ReportTemplate,
  type ServiceReport,
  reportCustomer,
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
  cancelReport,
  reopenReport,
  type ReportDraftInput,
} from "@/app/(app)/tasks/report-actions";

type Person = { id: string; name: string };

// The "Service reports" block in the task window: one report per visit.
export default function TaskReports({
  taskId,
  editable,
  companyName,
  autoOpen,
  onReports,
  onEditorClose,
}: {
  taskId: string;
  editable: boolean;
  companyName?: string;
  // "new" starts a report straight away; a report id opens that report. A
  // ":<n>" suffix makes a repeat request (same report again) count as new.
  autoOpen?: string;
  // The finish-job flow watches the list and hears when a report is closed.
  onReports?: (reports: ServiceReport[]) => void;
  onEditorClose?: (reports: ServiceReport[]) => void;
}) {
  const t = useT();
  const [reports, setReports] = useState<ServiceReport[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [head, setHead] = useState(false);

  useEffect(() => {
    let alive = true;
    listReports(taskId).then((res) => {
      if (!alive) return;
      if ("error" in res && res.error) {
        // Table not there yet (migration not applied): stay quiet, show nothing.
        setReports([]);
        return;
      }
      const ok = res as { reports: ServiceReport[]; people: Person[]; isHead: boolean };
      setReports(ok.reports);
      setPeople(ok.people ?? []);
      setHead(!!ok.isHead);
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

  // Home shortcuts land here: once the list is in, start or open the report
  // they asked for (once per link, so closing it does not bring it back).
  const autoDone = useRef<string | null>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!autoOpen || reports === null || autoDone.current === autoOpen) return;
    autoDone.current = autoOpen;
    const want = autoOpen.split(":")[0];
    if (want !== "new" && !reports.some((r) => r.id === want)) return;
    sectionRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    if (want === "new") {
      if (editable) openChooser();
    } else {
      setOpenId(want);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpen, reports]);

  useEffect(() => {
    if (reports) onReports?.(reports);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reports]);

  const open = reports?.find((r) => r.id === openId) ?? null;

  return (
    <div ref={sectionRef} className="scroll-mt-4">
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink-muted">{t("report.section")}</h2>
        {editable && (
          <button
            type="button"
            onClick={openChooser}
            disabled={creating}
            className="-mr-2 flex min-h-[36px] items-center rounded-md px-2 text-[13px] font-medium text-brand-600 transition hover:bg-surface-soft disabled:opacity-60"
          >
            + {t("report.new")}
          </button>
        )}
      </div>

      {reports === null ? (
        <div className="h-12 animate-pulse rounded-md bg-surface-soft" />
      ) : reports.length === 0 ? (
        <p className="py-1 text-[15px] text-ink-faint">
          {t("report.none")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {reports.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setOpenId(r.id)}
                className="flex w-full items-center gap-2.5 rounded-lg border border-surface-border bg-surface px-3 py-2.5 text-left transition hover:bg-surface-soft"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-ink">
                    {r.number ?? t("report.draft")} · {formatDate(r.visit_date)}
                  </span>
                  <span className="block truncate text-[13px] text-ink-muted">
                    {reportTitle(r.template)} · {engineerNames(r) || "—"}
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
          isHead={head}
          people={people}
          companyName={companyName}
          onChange={upsert}
          onDeleted={(id) => {
            setReports((l) => (l ?? []).filter((x) => x.id !== id));
            setOpenId(null);
          }}
          onClose={() => {
            setOpenId(null);
            onEditorClose?.(reports ?? []);
          }}
        />
      )}
    </div>
  );
}

export function StatusChip({ status }: { status: ServiceReport["status"] }) {
  const t = useT();
  const tone =
    status === "signed" ? "done" : status === "refused" || status === "cancelled" ? "stuck" : status === "awaiting_customer" ? "warn" : "neutral";
  return (
    <span
      className="shrink-0 rounded px-2 py-0.5 text-xs font-medium"
      style={{ background: `rgb(var(--tone-${tone}) / 0.16)`, color: `rgb(var(--tone-${tone}-ink))` }}
    >
      {t(`report.status.${status}` as StringKey)}
    </span>
  );
}

type Step = "form" | "engineerSign" | "view" | "customerSign" | "link" | "cancel";

function ReportEditor({
  report,
  editable,
  isHead,
  people,
  companyName,
  onChange,
  onDeleted,
  onClose,
}: {
  report: ServiceReport;
  editable: boolean;
  isHead: boolean;
  people: Person[];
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
    engineer_ids: reportEngineers(report).map((e) => e.id).filter(Boolean),
    customer_on_report: reportCustomer(report.info),
    machine_user: report.info?.machine_user ?? report.info?.contact_person ?? "",
    save_to_card: true,
  }));
  // Names for the engineers on the draft (people list first, then the report's own copy).
  const nameOf = (id: string) =>
    people.find((p) => p.id === id)?.name ?? reportEngineers(report).find((e) => e.id === id)?.name ?? "?";
  const [cancelReason, setCancelReason] = useState("");

  // ---- Auto-save -----------------------------------------------------------
  // While writing a draft: a copy goes to this phone on every change (no
  // signal at the customer is fine), and to the server 2 s after typing
  // stops, when the app is hidden, and on close.
  const editingDraft = editable && report.status === "draft";
  const localKey = `report.draft.${report.id}`;
  const savedJson = useRef<string>("");
  if (!savedJson.current) savedJson.current = JSON.stringify(draft);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const inFlight = useRef(false);
  const alive = useRef(true);
  const [auto, setAuto] = useState<{ state: "idle" | "saving" | "saved" | "offline"; at?: Date }>({ state: "idle" });

  const forgetLocal = () => {
    try {
      localStorage.removeItem(localKey);
    } catch {
      /* ignore */
    }
  };

  const autoSave = useCallback(async (): Promise<void> => {
    const json = JSON.stringify(draftRef.current);
    if (json === savedJson.current || inFlight.current) return;
    inFlight.current = true;
    setAuto((a) => ({ ...a, state: "saving" }));
    let ok = false;
    try {
      const res: any = await saveReport(report.id, JSON.parse(json), { quiet: true });
      if (res && !res.error) {
        ok = true;
        savedJson.current = json;
        onChangeRef.current(res.report);
        if (JSON.stringify(draftRef.current) === json) {
          try {
            localStorage.removeItem(localKey);
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      /* offline */
    } finally {
      inFlight.current = false;
    }
    if (!alive.current) return;
    setAuto(ok ? { state: "saved", at: new Date() } : { state: "offline" });
    // Typed more while saving, or no connection: try again shortly.
    if (JSON.stringify(draftRef.current) !== savedJson.current) setTimeout(() => alive.current && autoSave(), ok ? 2000 : 15000);
  }, [report.id, localKey]);

  // A copy left on this phone from last time (closed without signal, app
  // killed): bring it back if it is newer than what the server has.
  useEffect(() => {
    if (!editingDraft) return;
    try {
      const raw = localStorage.getItem(localKey);
      if (!raw) return;
      const saved = JSON.parse(raw) as { at: string; draft: ReportDraftInput };
      if (new Date(saved.at) > new Date(report.updated_at) && JSON.stringify(saved.draft) !== savedJson.current) {
        setDraft(saved.draft);
        toast(t("report.restored"), "success");
      } else localStorage.removeItem(localKey);
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!editingDraft) return;
    const json = JSON.stringify(draft);
    if (json === savedJson.current) return;
    try {
      localStorage.setItem(localKey, JSON.stringify({ at: new Date().toISOString(), draft }));
    } catch {
      /* ignore */
    }
    const timer = setTimeout(autoSave, 2000);
    return () => clearTimeout(timer);
  }, [draft, editingDraft, localKey, autoSave]);

  useEffect(() => {
    alive.current = true;
    const flush = () => {
      if (document.visibilityState === "hidden") autoSave();
    };
    const online = () => autoSave();
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("online", online);
    return () => {
      alive.current = false;
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("online", online);
    };
  }, [autoSave]);

  async function close() {
    if (editingDraft && JSON.stringify(draftRef.current) !== savedJson.current) await autoSave();
    onClose();
  }
  const set = <K extends keyof ReportDraftInput>(k: K, v: ReportDraftInput[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const engineerPads = useRef<Record<string, SignaturePadHandle | null>>({});
  const customerPad = useRef<SignaturePadHandle>(null);
  const [cust, setCust] = useState({
    name: report.info?.machine_user || report.customer_name || report.info?.contact_person || "",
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
        savedJson.current = JSON.stringify(draft);
        forgetLocal();
        setAuto({ state: "saved", at: new Date() });
        onChange(res.report);
        toast(t("report.saved"), "success");
      }
    );

  function goSign() {
    if (draft.engineer_ids.length === 0) {
      setError(t("report.needEngineer"));
      return;
    }
    if (!draft.work_done.trim()) {
      setError(t("report.needWorkDone"));
      return;
    }
    setError(null);
    setStep("engineerSign");
  }

  function signEngineer() {
    const sigs: Record<string, string> = {};
    for (const id of draft.engineer_ids) {
      const sig = engineerPads.current[id]?.toDataUrl();
      if (!sig) {
        setError(`${t("report.drawSignature")} — ${nameOf(id)}`);
        return;
      }
      sigs[id] = sig;
    }
    run(
      () => engineerSign(report.id, draft, sigs),
      (res: any) => {
        savedJson.current = JSON.stringify(draft);
        forgetLocal();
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

  function reopen() {
    if (!confirm(t("report.headEditConfirm"))) return;
    run(
      () => reopenReport(report.id),
      (res: any) => {
        onChange(res.report);
        setLink(null);
        setStep("form");
      }
    );
  }

  function cancel() {
    if (!cancelReason.trim()) {
      setError(t("report.cancelReasonNeeded"));
      return;
    }
    run(
      () => cancelReport(report.id, cancelReason),
      (res: any) => {
        onChange(res.report);
        setStep("view");
        toast(t("report.cancelled"), "success");
      }
    );
  }

  function remove() {
    if (!confirm(t("report.confirmDelete"))) return;
    savedJson.current = JSON.stringify(draftRef.current);
    run(
      () => deleteReport(report.id),
      () => {
        forgetLocal();
        onDeleted(report.id);
      }
    );
  }

  const message = link
    ? `Merhaba,${reportCustomer(report.info) ? ` ${reportCustomer(report.info)} için` : ""} ${formatDate(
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
        {(!report.number || isHead) && (
          <button
            className={`${btn} border-[1.5px]`}
            style={{ borderColor: "rgb(var(--tone-stuck) / var(--tone-ring))", color: "rgb(var(--tone-stuck-ink))" }}
            onClick={report.number ? () => setStep("cancel") : remove}
            disabled={busy}
          >
            {report.number ? t("report.cancel") : t("common.delete")}
          </button>
        )}
        <span className="flex-1" />
        <span
          className="order-first basis-full text-center text-xs text-ink-faint empty:hidden sm:order-none sm:basis-auto sm:text-right"
          aria-live="polite"
        >
          {auto.state === "saving"
            ? t("report.autoSaving")
            : auto.state === "offline"
              ? t("report.autoOffline")
              : auto.state === "saved" && auto.at
                ? `✓ ${t("report.autoSaved")} ${auto.at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                : ""}
        </span>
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
  } else if (step === "cancel") {
    footer = (
      <div className="flex gap-2">
        <button className={secondary} onClick={() => setStep(isDraft && editable ? "form" : "view")} disabled={busy}>
          ← {t("report.back")}
        </button>
        <span className="flex-1" />
        <button
          className={`${btn} text-white hover:opacity-90`}
          style={{ background: "rgb(var(--tone-stuck-ink))" }}
          onClick={cancel}
          disabled={busy}
        >
          {busy ? t("common.saving") : t("report.cancelConfirm")}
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
        {report.status === "awaiting_customer" && isHead && (
          <>
            <button className={secondary} onClick={() => setStep("cancel")} disabled={busy}>
              {t("report.cancel")}
            </button>
            <button className={secondary} onClick={reopen} disabled={busy}>
              {t("report.headEdit")}
            </button>
          </>
        )}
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
    <Modal title={title} onClose={close} footer={footer} wide>
      <div className="flex flex-col gap-4 p-4 md:p-6">
        {step === "form" && <ReportForm report={report} draft={draft} set={set} people={people} nameOf={nameOf} />}

        {step === "engineerSign" && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-ink-muted">
              {draft.engineer_ids.length > 1 ? t("report.engineersSignHint") : t("report.engineerSignHint")}
            </p>
            {draft.engineer_ids.map((id) => (
              <div key={id}>
                <p className="mb-1.5 text-[13px] font-semibold text-ink">{nameOf(id)}</p>
                <SignaturePad
                  ref={(h) => {
                    engineerPads.current[id] = h;
                  }}
                  clearLabel={t("report.clear")}
                  hint={t("report.signHere")}
                />
              </div>
            ))}
            <p className="text-xs text-ink-faint">{t("report.lockWarning")}</p>
          </div>
        )}

        {step === "cancel" && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ink-muted">{t("report.cancelHint")}</p>
            <div>
              <label className="label">{t("report.cancelReason")} *</label>
              <textarea
                className="input min-h-[90px] py-2"
                value={cancelReason}
                maxLength={1000}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </div>
          </div>
        )}

        {step === "view" && (
          <>
            {report.status === "cancelled" && (
              <p
                className="rounded-xl px-3 py-2.5 text-xs"
                style={{ background: "rgb(var(--tone-stuck) / 0.16)", color: "rgb(var(--tone-stuck-ink))" }}
              >
                <b>{t("report.status.cancelled")}</b>
                {report.cancelled_at ? ` · ${stamp(report.cancelled_at)}` : ""} — {report.cancel_reason}
              </p>
            )}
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
  people,
  nameOf,
}: {
  report: ServiceReport;
  draft: ReportDraftInput;
  set: <K extends keyof ReportDraftInput>(k: K, v: ReportDraftInput[K]) => void;
  people: Person[];
  nameOf: (id: string) => string;
}) {
  const t = useT();
  const info = report.info ?? {};
  const machine = [info.brand, info.model].filter(Boolean).join(" ");

  // The checklist split into sections ("## Title" lines). A training form is
  // mostly the checklist, so there it comes before the other fields.
  const checklistFirst = report.template?.kind === "training";
  const groups: { title: string; items: number[] }[] = [];
  draft.checklist.forEach((c, i) => {
    if (isSection(c.label)) groups.push({ title: sectionTitle(c.label), items: [] });
    else {
      if (!groups.length) groups.push({ title: "", items: [] });
      groups[groups.length - 1].items.push(i);
    }
  });
  const tick = (idx: number[], done: boolean) =>
    set(
      "checklist",
      draft.checklist.map((x, j) => (idx.includes(j) ? { ...x, done } : x))
    );
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const doneCount = groups.reduce((n, g) => n + g.items.filter((i) => draft.checklist[i].done).length, 0);
  const checklistBlock = total > 0 && (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label className="label !mb-0">{t("report.checks")}</label>
        <span className="text-xs font-semibold text-ink-muted tabular-nums">
          {doneCount}/{total}
        </span>
      </div>
      <div className="flex flex-col gap-3">
        {groups.map((g, gi) => {
          const all = g.items.length > 0 && g.items.every((i) => draft.checklist[i].done);
          return (
            <div key={gi}>
              {g.title && (
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="text-[13px] font-bold text-ink">{g.title}</p>
                  {g.items.length > 1 && (
                    <button
                      type="button"
                      className="shrink-0 text-xs font-semibold text-brand-600"
                      onClick={() => tick(g.items, !all)}
                    >
                      {all ? t("report.untickAll") : t("report.tickAll")}
                    </button>
                  )}
                </div>
              )}
              <div className="divide-y divide-surface-border overflow-hidden rounded-xl border border-surface-border bg-surface">
                {g.items.map((i) => {
                  const c = draft.checklist[i];
                  return (
                    <label
                      key={i}
                      className="flex min-h-[44px] cursor-pointer items-center gap-2.5 px-3 py-2 text-[13px] leading-snug text-ink"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0"
                        checked={c.done}
                        onChange={(e) => tick([i], e.target.checked)}
                      />
                      {c.label}
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      <div className="rounded-2xl bg-surface-soft p-3 text-xs text-ink-muted">
        <p>
          {[machine, info.serial && `SN ${info.serial}`, info.city].filter(Boolean).join(" · ") || "—"}
        </p>
        <p className="mt-1 text-ink-faint">{t("report.infoHint")}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">{t("report.customerOnReport")}</label>
          <input
            className="input"
            value={draft.customer_on_report ?? ""}
            placeholder={info.customer || t("task.noCustomer")}
            maxLength={200}
            onChange={(e) => set("customer_on_report", e.target.value)}
          />
          {info.customer && (draft.customer_on_report ?? "").trim() && draft.customer_on_report!.trim() !== info.customer && (
            <p className="mt-1 text-xs text-ink-faint">
              {t("report.customerOnlyHere")}{" "}
              <button type="button" className="font-semibold text-brand-600" onClick={() => set("customer_on_report", info.customer!)}>
                {t("report.useCardName")}
              </button>
            </p>
          )}
        </div>
        <div>
          <label className="label">{t("report.machineUser")}</label>
          <input
            className="input"
            value={draft.machine_user ?? ""}
            placeholder={t("report.machineUserHint")}
            maxLength={120}
            autoComplete="off"
            onChange={(e) => set("machine_user", e.target.value)}
          />
          {(draft.machine_user ?? "").trim() && draft.machine_user!.trim() !== (info.contact_person ?? "") && (
            <label className="mt-1.5 flex items-start gap-2 text-xs text-ink-muted">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={draft.save_to_card !== false}
                onChange={(e) => set("save_to_card", e.target.checked)}
              />
              <span>{t("report.saveUserToCard")}</span>
            </label>
          )}
        </div>
      </div>

      <EngineerPicker ids={draft.engineer_ids} people={people} nameOf={nameOf} onChange={(ids) => set("engineer_ids", ids)} />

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

      {checklistFirst && checklistBlock}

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
        if (f.type === "people") {
          return (
            <PeopleField
              key={f.id}
              label={f.label}
              rows={Array.isArray(value) ? value : []}
              onChange={(rows) => answer(rows.length ? rows : undefined)}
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

      {!checklistFirst && checklistBlock}

      <p className="text-xs text-ink-faint">{t("report.partsHint")}</p>
    </>
  );
}

// A list of people (name + title), e.g. who was trained. Empty rows are kept
// while typing and dropped when the report is saved.
function PeopleField({
  label,
  rows,
  onChange,
}: {
  label: string;
  rows: string[];
  onChange: (rows: string[]) => void;
}) {
  const t = useT();
  const list = rows.length ? rows.map(personRow) : [{ name: "", title: "" }];
  const update = (next: { name: string; title: string }[]) =>
    onChange(next.every((r) => !r.name && !r.title) ? [] : next.map((r) => personValue(r.name, r.title)));
  return (
    <div>
      <label className="label">{label}</label>
      <div className="flex flex-col gap-1.5">
        {list.map((r, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_40px] gap-1.5">
            <input
              className="input min-w-0"
              value={r.name}
              maxLength={80}
              placeholder={t("report.personName")}
              onChange={(e) => update(list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <input
              className="input min-w-0"
              value={r.title}
              maxLength={80}
              placeholder={t("report.personTitle")}
              onChange={(e) => update(list.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
            />
            <button
              type="button"
              aria-label={t("tpl.remove")}
              className="h-11 w-10 rounded-lg text-lg text-ink-faint hover:bg-surface-soft hover:text-ink"
              onClick={() => update(list.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      {list.length < MAX_PEOPLE && (
        <button
          type="button"
          className="mt-1.5 text-sm font-semibold text-brand-600"
          onClick={() => onChange([...list.map((r) => personValue(r.name, r.title)), ""])}
        >
          + {t("report.addPerson")}
        </button>
      )}
    </div>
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

// The engineers on the visit. Each one signs the report for themselves.
function EngineerPicker({
  ids,
  people,
  nameOf,
  onChange,
}: {
  ids: string[];
  people: Person[];
  nameOf: (id: string) => string;
  onChange: (ids: string[]) => void;
}) {
  const t = useT();
  const rest = people.filter((p) => !ids.includes(p.id));
  return (
    <div>
      <label className="label">{t("report.engineers")} *</label>
      <div className="flex flex-wrap items-center gap-1.5">
        {ids.map((id) => (
          <span
            key={id}
            className="flex h-9 items-center gap-1 rounded-full border-[1.5px] border-ink bg-surface pl-3 pr-1 text-xs font-semibold text-ink"
          >
            {nameOf(id)}
            <button
              type="button"
              aria-label={t("common.delete")}
              onClick={() => onChange(ids.filter((x) => x !== id))}
              className="flex h-7 w-7 items-center justify-center rounded-full text-ink-muted hover:bg-surface-soft"
            >
              ×
            </button>
          </span>
        ))}
        {ids.length < 8 && rest.length > 0 && (
          <select
            className="h-9 rounded-full border-[1.5px] border-dashed border-surface-border bg-surface px-3 text-xs font-semibold text-ink-muted"
            value=""
            onChange={(e) => e.target.value && onChange([...ids, e.target.value])}
          >
            <option value="">+ {t("report.addEngineer")}</option>
            {rest.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {ids.length === 0 && <p className="mt-1 text-xs text-ink-faint">{t("report.needEngineer")}</p>}
    </div>
  );
}
