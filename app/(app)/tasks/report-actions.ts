"use server";

import { createHash, randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/auth";
import { isHead } from "@/lib/permissions";
import {
  KIND_VISIT,
  REPORT_COLUMNS,
  REPORT_RESULTS,
  SIGN_LINK_DAYS,
  TEMPLATE_COLUMNS,
  MAX_PHOTOS_PER_FIELD,
  MAX_PEOPLE,
  MODEL_KINDS,
  checklistFrom,
  isReportPhotoPath,
  isSection,
  personRow,
  personValue,
  templateFields,
  type AnswerValue,
  type ChecklistItem,
  type ReportInfo,
  type ReportEngineer,
  type ReportPart,
  type ReportResult,
  type ReportTemplate,
  type ServiceReport,
  type TemplateSnapshot,
} from "@/lib/reports";

type Supa = ReturnType<typeof createClient>;

export type ReportDraftInput = {
  visit_date: string;
  left_date: string | null;
  arrived_at: string | null;
  left_at: string | null;
  complaint: string;
  findings: string;
  work_done: string;
  recommendations: string;
  result: ReportResult;
  checklist: ChecklistItem[];
  answers: Record<string, AnswerValue>;
  engineer_ids: string[];
  // Customer name as printed on this report, and who uses the machine.
  customer_on_report?: string;
  machine_user?: string;
  // Also put machine_user on the customer card as its contact person.
  save_to_card?: boolean;
};

// The report's own customer name / machine user on top of the card copy.
function withReportNames(info: ReportInfo, d: ReportDraftInput): ReportInfo {
  const name = (d.customer_on_report ?? "").trim().slice(0, 200);
  const user = (d.machine_user ?? "").trim().slice(0, 120);
  const out: ReportInfo = { ...info };
  delete out.customer_on_report;
  delete out.machine_user;
  if (name && name !== (info.customer ?? "")) out.customer_on_report = name;
  if (user) out.machine_user = user;
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The engineers picked on the form, with their names as the team list has
// them (never trusted from the browser).
async function resolveEngineers(supabase: Supa, ids: string[]): Promise<ReportEngineer[]> {
  const wanted = Array.from(new Set((ids ?? []).filter((x) => UUID.test(x)))).slice(0, 8);
  if (wanted.length === 0) return [];
  const { data } = await supabase.from("profiles").select("id, full_name, first_name").in("id", wanted);
  const byId = new Map((data ?? []).map((p: any) => [p.id as string, (p.full_name || p.first_name || "") as string]));
  return wanted.filter((id) => byId.has(id)).map((id) => ({ id, name: byId.get(id)! }));
}

const MAX_SIGNATURE = 400_000;

function refresh() {
  revalidatePath("/tasks");
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

// The checklist and the extra fields always follow the report's own copy of
// its template: what the browser sends only decides the ticks and the answers.
function cleanDraft(id: string, d: ReportDraftInput, template: TemplateSnapshot) {
  const time = (v: string | null) => (v && /^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : null);
  const text = (v: string) => (v ?? "").slice(0, 5000);
  const ticked = new Set((d.checklist ?? []).filter((c) => c?.done).map((c) => c.label));
  const answers: Record<string, AnswerValue> = {};
  for (const f of templateFields(template)) {
    if (f.type === "builtin") continue;
    const v = d.answers?.[f.id];
    if (f.type === "yesno") {
      if (typeof v === "boolean") answers[f.id] = v;
    } else if (f.type === "photos") {
      if (Array.isArray(v)) {
        const paths = Array.from(new Set(v.filter((p) => isReportPhotoPath(id, p)))).slice(0, MAX_PHOTOS_PER_FIELD);
        if (paths.length) answers[f.id] = paths;
      }
    } else if (f.type === "people") {
      if (Array.isArray(v)) {
        const rows = v
          .map((x) => personRow(String(x)))
          .filter((r) => r.name)
          .slice(0, MAX_PEOPLE)
          .map((r) => personValue(r.name, r.title));
        if (rows.length) answers[f.id] = rows;
      }
    } else if (typeof v === "string" && v.trim()) {
      if (f.type === "choice" && !(f.options ?? []).includes(v)) continue;
      answers[f.id] = v.slice(0, f.type === "text" ? 2000 : 60);
    }
  }
  const isDate = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const visit_date = isDate(d.visit_date) ? d.visit_date : new Date().toISOString().slice(0, 10);
  return {
    visit_date,
    left_date: isDate(d.left_date) && d.left_date > visit_date ? d.left_date : null,
    arrived_at: time(d.arrived_at),
    left_at: time(d.left_at),
    complaint: text(d.complaint),
    findings: text(d.findings),
    work_done: text(d.work_done),
    recommendations: text(d.recommendations),
    result: REPORT_RESULTS.includes(d.result) ? d.result : "fixed",
    checklist: (template.checklist ?? []).map((label) => ({ label, done: !isSection(label) && ticked.has(label) })),
    answers,
  };
}

async function reportTemplate(supabase: Supa, id: string) {
  const { data } = await supabase.from("service_reports").select("task_id, template, info").eq("id", id).single();
  return data as { task_id: string; template: TemplateSnapshot; info: ReportInfo | null } | null;
}

function isSignature(v: string) {
  return typeof v === "string" && v.startsWith("data:image/png;base64,") && v.length <= MAX_SIGNATURE;
}

// Customer, place and machine as they are on the task right now.
async function snapshotInfo(supabase: Supa, taskId: string): Promise<ReportInfo> {
  const { data: task } = await supabase
    .from("tasks")
    .select("title, customer_id, city_id, company_id, model_id")
    .eq("id", taskId)
    .single();
  if (!task) return {};
  const [{ data: customer }, { data: city }, { data: brand }, { data: model }, { data: machines }] =
    await Promise.all([
      task.customer_id
        ? supabase
            .from("customers")
            .select("name, contact_person, contact_info, serial_number")
            .eq("id", task.customer_id)
            .single()
        : Promise.resolve({ data: null }),
      task.city_id
        ? supabase.from("cities").select("name").eq("id", task.city_id).single()
        : Promise.resolve({ data: null }),
      task.company_id
        ? supabase.from("companies").select("name").eq("id", task.company_id).single()
        : Promise.resolve({ data: null }),
      task.model_id
        ? supabase.from("machine_models").select("name").eq("id", task.model_id).single()
        : Promise.resolve({ data: null }),
      task.customer_id
        ? supabase
            .from("customer_machines")
            .select("model_id, serial_number")
            .eq("customer_id", task.customer_id)
            .order("created_at", { ascending: true })
        : Promise.resolve({ data: [] as { model_id: string | null; serial_number: string }[] }),
    ]);
  const list = (machines ?? []) as { model_id: string | null; serial_number: string }[];
  // The machine of this job: the customer's unit of the task's model, or their
  // only machine when there is just one.
  const machine =
    list.find((m) => task.model_id && m.model_id === task.model_id) ?? (list.length === 1 ? list[0] : null);
  const c = customer as { name: string; contact_person: string; contact_info: string; serial_number: string } | null;
  return {
    task_title: task.title ?? "",
    customer: c?.name ?? "",
    contact_person: c?.contact_person ?? "",
    contact_info: c?.contact_info ?? "",
    city: (city as { name: string } | null)?.name ?? "",
    brand: (brand as { name: string } | null)?.name ?? "",
    model: (model as { name: string } | null)?.name ?? "",
    serial: machine?.serial_number || (list.length <= 1 ? c?.serial_number ?? "" : ""),
  };
}

async function snapshotParts(supabase: Supa, taskId: string): Promise<ReportPart[]> {
  const { data } = await supabase
    .from("task_parts")
    .select("quantity, part:spare_part_id(name)")
    .eq("task_id", taskId);
  return (data ?? []).map((r: any) => ({ name: r.part?.name ?? "—", quantity: r.quantity ?? 1 }));
}

export async function listReports(taskId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("service_reports")
    .select(REPORT_COLUMNS)
    .eq("task_id", taskId)
    .order("created_at", { ascending: true });
  if (error) return { error: error.message };
  const [profile, { data: people }] = await Promise.all([
    getProfile(),
    supabase.from("profiles").select("id, full_name, first_name, role").order("full_name"),
  ]);
  return {
    ok: true as const,
    reports: (data ?? []) as unknown as ServiceReport[],
    isHead: isHead(profile),
    people: (people ?? []).map((p: any) => ({
      id: p.id as string,
      name: (p.full_name || p.first_name || "?") as string,
    })),
  };
}

// The templates the engineer can pick from for this task, and the one that
// fits best: the agreement template made for this task's machine model when
// the task is an agreement visit, otherwise the regular report.
export async function templatesForTask(taskId: string) {
  const supabase = createClient();
  const [{ data: list, error }, { data: task }, { data: visit }] = await Promise.all([
    supabase.from("report_templates").select(TEMPLATE_COLUMNS).order("position").order("name"),
    supabase.from("tasks").select("model_id").eq("id", taskId).single(),
    supabase.from("agreement_visits").select("id").eq("task_id", taskId).maybeSingle(),
  ]);
  if (error) return { error: error.message };
  const templates = (list ?? []) as ReportTemplate[];
  const modelId = (task as { model_id: string | null } | null)?.model_id ?? null;
  const forModel = templates.filter((t) => MODEL_KINDS.includes(t.kind) && modelId && t.model_ids?.includes(modelId));
  const generalAgreement = templates.find((t) => t.kind === "agreement" && !t.model_ids?.length);
  const suggested = visit
    ? (forModel.find((t) => t.kind === "agreement") ?? generalAgreement)?.id
    : templates.find((t) => t.kind === "repair")?.id;
  return {
    ok: true as const,
    templates,
    suggested: suggested ?? templates[0]?.id ?? null,
    matching: forModel.map((t) => t.id),
  };
}

export async function createReport(taskId: string, templateId: string) {
  const profile = await getProfile();
  if (!profile) return { error: "Not signed in." };
  const supabase = createClient();
  const { data: tpl } = await supabase
    .from("report_templates")
    .select(TEMPLATE_COLUMNS)
    .eq("id", templateId)
    .maybeSingle();
  if (!tpl) return { error: "Pick a report type." };
  const t = tpl as ReportTemplate;
  const template: TemplateSnapshot = { kind: t.kind, name: t.name, fields: t.fields, checklist: t.checklist };

  // A follow-up visit starts from what is still open: copy the complaint from
  // the last report of this task, otherwise the task's description.
  const [{ data: prev }, { data: task }] = await Promise.all([
    supabase
      .from("service_reports")
      .select("complaint")
      .eq("task_id", taskId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("tasks").select("description").eq("id", taskId).single(),
  ]);

  const info = await snapshotInfo(supabase, taskId);
  const { data, error } = await supabase
    .from("service_reports")
    .insert({
      task_id: taskId,
      info,
      complaint: (prev as { complaint: string } | null)?.complaint || (task as any)?.description || "",
      checklist: checklistFrom(t.checklist),
      template_id: t.id,
      template,
      visit_type: KIND_VISIT[t.kind],
      // The organizer prepares reports for others and picks the engineers
      // herself; everyone else starts with their own name on it.
      engineers:
        profile.role === "organizer" ? [] : [{ id: profile.id, name: profile.full_name || profile.first_name || "" }],
      customer_name: info.contact_person ?? "",
    })
    .select(REPORT_COLUMNS)
    .single();
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const, report: data as unknown as ServiceReport };
}

// quiet: auto-save while typing; the editor updates its own list, so skip
// re-rendering the page on every keystroke pause.
export async function saveReport(id: string, draft: ReportDraftInput, opts?: { quiet?: boolean }) {
  const supabase = createClient();
  const row = await reportTemplate(supabase, id);
  if (!row) return { error: "Report not found." };
  const engineers = await resolveEngineers(supabase, draft.engineer_ids);
  const { data, error } = await supabase
    .from("service_reports")
    .update({ ...cleanDraft(id, draft, row.template), engineers, info: withReportNames(row.info ?? {}, draft) })
    .eq("id", id)
    .select(REPORT_COLUMNS)
    .single();
  if (error) return { error: error.message };
  if (!opts?.quiet) refresh();
  return { ok: true as const, report: data as unknown as ServiceReport };
}

export async function deleteReport(id: string) {
  const supabase = createClient();
  const { error, count } = await supabase
    .from("service_reports")
    .delete({ count: "exact" })
    .eq("id", id)
    .eq("status", "draft")
    .is("number", null);
  if (error) return { error: error.message };
  if (!count) return { error: "Only a draft without a number can be deleted. A numbered report is cancelled." };
  refresh();
  return { ok: true as const };
}

// Every engineer on the report signs (one after another on the same phone).
// Content is saved one last time with fresh customer/machine/parts copies, and
// the database issues the number (or keeps it, after the head re-opened it).
export async function engineerSign(id: string, draft: ReportDraftInput, signatures: Record<string, string>) {
  const profile = await getProfile();
  if (!profile) return { error: "Not signed in." };
  const supabase = createClient();
  const row = await reportTemplate(supabase, id);
  if (!row) return { error: "Report not found." };
  const engineers = await resolveEngineers(supabase, draft.engineer_ids);
  if (engineers.length === 0) return { error: "Add at least one engineer to the report." };
  const missing = engineers.filter((e) => !isSignature(signatures?.[e.id] ?? ""));
  if (missing.length) return { error: `Missing signature: ${missing.map((e) => e.name).join(", ")}` };
  // The engineer changed who uses the machine and asked to keep it: put it on
  // the customer card (an engineer's edit goes to the head for approval, as
  // any customer edit does). A refusal here never blocks the signing.
  const user = (draft.machine_user ?? "").trim();
  if (draft.save_to_card && user) {
    const { data: task } = await supabase.from("tasks").select("customer_id").eq("id", row.task_id).single();
    const customerId = (task as { customer_id: string | null } | null)?.customer_id;
    if (customerId) {
      const { data: card } = await supabase.from("customers").select("contact_person").eq("id", customerId).single();
      if ((card as { contact_person: string | null } | null)?.contact_person !== user)
        await supabase.from("customers").update({ contact_person: user }).eq("id", customerId);
    }
  }
  const [snap, parts] = await Promise.all([snapshotInfo(supabase, row.task_id), snapshotParts(supabase, row.task_id)]);
  const info = withReportNames(snap, draft);
  const { data, error } = await supabase
    .from("service_reports")
    .update({
      ...cleanDraft(id, draft, row.template),
      info,
      parts,
      engineers: engineers.map((e) => ({ ...e, signature: signatures[e.id] })),
      engineer_signed_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select(REPORT_COLUMNS)
    .single();
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const, report: data as unknown as ServiceReport };
}

// Head: take a report that waits for the customer back to a draft so it can
// be corrected. It keeps its number; the engineers sign again and the old
// signing link stops working (the database does all of that).
export async function reopenReport(id: string) {
  const profile = await getProfile();
  if (!isHead(profile)) return { error: "Only the head can change a signed report." };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("service_reports")
    .update({ status: "draft" })
    .eq("id", id)
    .eq("status", "awaiting_customer")
    .select(REPORT_COLUMNS)
    .single();
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const, report: data as unknown as ServiceReport };
}

// Head: cancel a numbered report (İptal edildi). It stays on record.
export async function cancelReport(id: string, reason: string) {
  const profile = await getProfile();
  if (!isHead(profile)) return { error: "Only the head can cancel a report." };
  if (!reason.trim()) return { error: "Write why the report is cancelled." };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("service_reports")
    .update({ status: "cancelled", cancel_reason: reason.trim().slice(0, 1000) })
    .eq("id", id)
    .in("status", ["draft", "awaiting_customer"])
    .select(REPORT_COLUMNS)
    .single();
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const, report: data as unknown as ServiceReport };
}

// The customer signs on the engineer's phone.
export async function customerSignOnSite(
  id: string,
  input: { name: string; title: string; comment: string; signature: string }
) {
  if (!isSignature(input.signature)) return { error: "The customer signature is missing." };
  if (!input.name.trim()) return { error: "Enter the customer's name." };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("service_reports")
    .update({
      status: "signed",
      customer_name: input.name.trim().slice(0, 120),
      customer_title: input.title.trim().slice(0, 120),
      customer_comment: input.comment.trim().slice(0, 2000),
      customer_signature: input.signature,
      customer_sign_method: "on_site",
      sign_token_hash: null,
      sign_token_expires_at: null,
    })
    .eq("id", id)
    .eq("status", "awaiting_customer")
    .select(REPORT_COLUMNS)
    .single();
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const, report: data as unknown as ServiceReport };
}

// The customer is there but will not sign: record who and why.
export async function customerRefuseOnSite(id: string, input: { name: string; comment: string }) {
  if (!input.comment.trim()) return { error: "Write why the customer did not sign." };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("service_reports")
    .update({
      status: "refused",
      customer_name: input.name.trim().slice(0, 120),
      customer_comment: input.comment.trim().slice(0, 2000),
      customer_sign_method: "on_site",
      sign_token_hash: null,
      sign_token_expires_at: null,
    })
    .eq("id", id)
    .eq("status", "awaiting_customer")
    .select(REPORT_COLUMNS)
    .single();
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const, report: data as unknown as ServiceReport };
}

// Makes a fresh private signing link (any older link stops working). Only the
// hash is stored; the token itself is returned once, to build the URL.
export async function createSignLink(id: string) {
  const supabase = createClient();
  const token = randomBytes(24).toString("base64url");
  const expires = new Date(Date.now() + SIGN_LINK_DAYS * 86400000).toISOString();
  const { data, error } = await supabase
    .from("service_reports")
    .update({
      sign_token_hash: hashToken(token),
      sign_token_expires_at: expires,
      link_sent_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("status", "awaiting_customer")
    .select(REPORT_COLUMNS)
    .single();
  if (error) return { error: error.message };
  refresh();
  return { ok: true as const, token, report: data as unknown as ServiceReport };
}
