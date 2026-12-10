// Service reports: shared types and fixed lists. Free of browser and server
// code so the task screen, the printed report and the public signing page all
// use the same rules.

export type ReportStatus = "draft" | "awaiting_customer" | "signed" | "refused" | "cancelled";

// One engineer on the visit. The signature is there once they have signed.
export interface ReportEngineer {
  id: string;
  name: string;
  signature?: string | null;
  signed_at?: string | null;
}
export type ReportResult = "fixed" | "partly_fixed" | "waiting_part" | "revisit" | "not_fixed";
export type VisitType = "installation" | "maintenance" | "repair" | "warranty" | "training" | "other";

export interface ReportInfo {
  customer?: string;
  contact_person?: string;
  contact_info?: string;
  city?: string;
  brand?: string;
  model?: string;
  serial?: string;
  task_title?: string;
  // Set on the report itself: the customer name as it should be printed
  // (only when it differs from the customer card) and the person who uses /
  // is responsible for the machine.
  customer_on_report?: string;
  machine_user?: string;
}

// The customer name printed on a report.
export function reportCustomer(info: ReportInfo | null | undefined): string {
  return info?.customer_on_report || info?.customer || "";
}

export interface ReportPart {
  name: string;
  quantity: number;
}

export interface ChecklistItem {
  label: string;
  done: boolean;
}

// ---------- templates ----------
export type TemplateKind = "installation" | "repair" | "agreement" | "training";
export const TEMPLATE_KINDS: TemplateKind[] = ["repair", "installation", "agreement", "training"];
// Kinds whose templates are made per machine model (empty list = general).
export const MODEL_KINDS: TemplateKind[] = ["agreement", "training"];
export type BuiltinField = "complaint" | "findings" | "work_done" | "result" | "recommendations";
export const BUILTIN_FIELDS: BuiltinField[] = ["complaint", "findings", "work_done", "result", "recommendations"];
export type CustomFieldType = "text" | "yesno" | "number" | "choice" | "photos" | "people";
export const CUSTOM_FIELD_TYPES: CustomFieldType[] = ["text", "yesno", "number", "choice", "photos", "people"];

// A "people" answer is a list of "name<TAB>title" rows (e.g. who was trained).
export const MAX_PEOPLE = 20;
export function personRow(v: string): { name: string; title: string } {
  const [name = "", title = ""] = String(v ?? "").split("\t");
  return { name: name.trim(), title: title.trim() };
}
export function personValue(name: string, title: string): string {
  const clean = (x: string) => x.replace(/\t/g, " ").slice(0, 80);
  return title.trim() ? `${clean(name)}\t${clean(title)}` : clean(name);
}

// A checklist line starting with "## " is a section title, not a tick box.
export const SECTION_PREFIX = "## ";
export function isSection(label: string): boolean {
  return typeof label === "string" && label.startsWith(SECTION_PREFIX);
}
export function sectionTitle(label: string): string {
  return label.slice(SECTION_PREFIX.length).trim();
}

// Photos live in the private "report-photos" bucket under <report id>/.
export const REPORT_PHOTO_BUCKET = "report-photos";
export const MAX_PHOTOS_PER_FIELD = 12;
export function isReportPhotoPath(reportId: string, v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.startsWith(reportId + "/") &&
    /^[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,64}\.(webp|jpe?g|png)$/i.test(v)
  );
}

export interface TemplateField {
  id: string; // builtin name, or "f_…" for the head's own fields
  type: "builtin" | CustomFieldType;
  label: string;
  hidden?: boolean;
  unit?: string; // number
  options?: string[]; // choice
}

// What a report keeps of its template.
export interface TemplateSnapshot {
  kind?: TemplateKind;
  name?: string;
  fields?: TemplateField[];
  checklist?: string[];
}

export interface ReportTemplate {
  id: string;
  kind: TemplateKind;
  name: string;
  fields: TemplateField[];
  checklist: string[];
  model_ids: string[];
  position: number;
  updated_at: string;
}

export const TEMPLATE_COLUMNS = "id, kind, name, fields, checklist, model_ids, position, updated_at";

export type AnswerValue = string | boolean | string[];

// Every photo path on a report, to sign links for in one go.
export function reportPhotoPaths(r: Pick<ServiceReport, "template" | "answers">): string[] {
  const out: string[] = [];
  for (const f of templateFields(r.template)) {
    if (f.type !== "photos" || f.hidden) continue;
    const v = r.answers?.[f.id];
    if (Array.isArray(v)) out.push(...v.filter((x) => typeof x === "string"));
  }
  return out;
}

// Reports made before templates existed (and the fallback) look like this.
export const DEFAULT_FIELDS: TemplateField[] = [
  { id: "complaint", type: "builtin", label: "Müşteri şikayeti" },
  { id: "findings", type: "builtin", label: "Tespit (Teşhis)" },
  { id: "work_done", type: "builtin", label: "Yapılan işlem (Çözüm)" },
  { id: "result", type: "builtin", label: "Sonuç" },
  { id: "recommendations", type: "builtin", label: "Öneriler / notlar" },
];

export function templateFields(t: TemplateSnapshot | null | undefined): TemplateField[] {
  return Array.isArray(t?.fields) && t!.fields!.length ? t!.fields! : DEFAULT_FIELDS;
}

export function visibleFields(t: TemplateSnapshot | null | undefined): TemplateField[] {
  return templateFields(t).filter((f) => !f.hidden || f.id === "work_done");
}

export function reportTitle(t: TemplateSnapshot | null | undefined): string {
  return t?.name?.trim() || "Servis Raporu";
}

export const KIND_VISIT: Record<TemplateKind, VisitType> = {
  installation: "installation",
  repair: "repair",
  agreement: "maintenance",
  training: "training",
};

// Turn the head's edits into a clean template: built-ins always present once,
// work_done never hidden, custom fields well-formed.
export function cleanTemplate(input: { name: string; fields: TemplateField[]; checklist: string[] }) {
  const seen = new Set<string>();
  const fields: TemplateField[] = [];
  for (const f of input.fields ?? []) {
    if (!f || typeof f.id !== "string" || seen.has(f.id)) continue;
    const label = String(f.label ?? "").trim().slice(0, 120);
    if (f.type === "builtin") {
      if (!BUILTIN_FIELDS.includes(f.id as BuiltinField)) continue;
      fields.push({
        id: f.id,
        type: "builtin",
        label: label || DEFAULT_FIELDS.find((d) => d.id === f.id)!.label,
        ...(f.hidden && f.id !== "work_done" ? { hidden: true } : {}),
      });
    } else if (CUSTOM_FIELD_TYPES.includes(f.type as CustomFieldType) && /^f_[a-z0-9_]{1,30}$/.test(f.id)) {
      if (!label) continue;
      const out: TemplateField = { id: f.id, type: f.type, label };
      if (f.type === "number" && f.unit?.trim()) out.unit = f.unit.trim().slice(0, 20);
      if (f.type === "choice") {
        out.options = (f.options ?? []).map((o) => String(o).trim().slice(0, 60)).filter(Boolean).slice(0, 20);
        if (out.options.length === 0) continue;
      }
      fields.push(out);
    } else continue;
    seen.add(f.id);
  }
  for (const d of DEFAULT_FIELDS) if (!seen.has(d.id)) fields.push({ ...d, hidden: d.id !== "work_done" });
  if (fields.length > 60) fields.length = 60;
  const checklist = (input.checklist ?? [])
    .map((c) => String(c ?? "").trim().slice(0, 160))
    .filter((c) => c && !(isSection(c) && !sectionTitle(c)))
    .slice(0, 80);
  return { name: String(input.name ?? "").trim().slice(0, 120), fields, checklist };
}

export interface ServiceReport {
  id: string;
  task_id: string;
  number: string | null;
  status: ReportStatus;
  visit_date: string; // the day the engineer arrived
  left_date: string | null; // the day they left; null = same day
  arrived_at: string | null;
  left_at: string | null;
  visit_type: VisitType;
  complaint: string;
  findings: string;
  work_done: string;
  recommendations: string;
  result: ReportResult;
  checklist: ChecklistItem[];
  template_id: string | null;
  template: TemplateSnapshot;
  answers: Record<string, AnswerValue>;
  info: ReportInfo;
  parts: ReportPart[];
  engineers: ReportEngineer[];
  cancel_reason: string;
  cancelled_at: string | null;
  engineer_id: string | null;
  engineer_name: string;
  engineer_signature: string | null;
  engineer_signed_at: string | null;
  customer_name: string;
  customer_title: string;
  customer_signature: string | null;
  customer_signed_at: string | null;
  customer_sign_method: "on_site" | "link" | null;
  customer_comment: string;
  sign_token_expires_at: string | null;
  link_sent_at: string | null;
  created_at: string;
  updated_at: string;
}

// Everything except the token hash and signer details — what the app reads.
export const REPORT_COLUMNS =
  "id, task_id, number, status, visit_date, left_date, arrived_at, left_at, visit_type, complaint, findings, work_done, recommendations, result, checklist, template_id, template, answers, info, parts, engineers, cancel_reason, cancelled_at, engineer_id, engineer_name, engineer_signature, engineer_signed_at, customer_name, customer_title, customer_signature, customer_signed_at, customer_sign_method, customer_comment, sign_token_expires_at, link_sent_at, created_at, updated_at";

export const REPORT_RESULTS: ReportResult[] = ["fixed", "partly_fixed", "waiting_part", "revisit", "not_fixed"];
export const VISIT_TYPES: VisitType[] = ["repair", "maintenance", "installation", "warranty", "training", "other"];

// Turkish wording for the documents the customer sees (printed report and the
// signing page), in the same voice as the existing printed reports.
export const RESULT_TR: Record<ReportResult, string> = {
  fixed: "Arıza giderildi",
  partly_fixed: "Kısmen giderildi",
  waiting_part: "Parça bekleniyor",
  revisit: "Tekrar ziyaret gerekli",
  not_fixed: "Giderilemedi",
};

export const VISIT_TYPE_TR: Record<VisitType, string> = {
  installation: "Kurulum",
  maintenance: "Periyodik bakım",
  repair: "Arıza / onarım",
  warranty: "Garanti",
  training: "Eğitim",
  other: "Diğer",
};

// Result colour on chips: the board's tone tokens.
export const RESULT_TONE: Record<ReportResult, "done" | "warn" | "stuck" | "progress"> = {
  fixed: "done",
  partly_fixed: "warn",
  waiting_part: "warn",
  revisit: "progress",
  not_fixed: "stuck",
};

export const SIGN_LINK_DAYS = 7;

// The engineers of a report (older rows only had the single columns).
export function reportEngineers(r: Pick<ServiceReport, "engineers" | "engineer_id" | "engineer_name" | "engineer_signature" | "engineer_signed_at">): ReportEngineer[] {
  if (Array.isArray(r.engineers) && r.engineers.length) return r.engineers;
  if (!r.engineer_name) return [];
  return [{ id: r.engineer_id ?? "", name: r.engineer_name, signature: r.engineer_signature, signed_at: r.engineer_signed_at }];
}

export function engineerNames(r: Pick<ServiceReport, "engineers" | "engineer_name">): string {
  const list = Array.isArray(r.engineers) ? r.engineers.map((e) => e.name).filter(Boolean) : [];
  return list.length ? list.join(", ") : r.engineer_name || "";
}

export function checklistFrom(labels: string[] | undefined): ChecklistItem[] {
  return (labels ?? []).map((label) => ({ label, done: false }));
}

// The visit as one line: "03.12.2026 · 10:00 – 11:30", or across days
// "03.12.2026 10:00 → 05.12.2026 16:00 (3 gün)".
export function visitSpan(
  r: Pick<ServiceReport, "visit_date" | "left_date" | "arrived_at" | "left_at">,
  fmt: (d: string) => string
): string {
  const a = shortTime(r.arrived_at);
  const l = shortTime(r.left_at);
  if (!r.left_date || r.left_date === r.visit_date) {
    const times = [a, l].filter(Boolean).join(" – ");
    return [fmt(r.visit_date), times].filter(Boolean).join(" · ");
  }
  const days = Math.round((Date.parse(r.left_date) - Date.parse(r.visit_date)) / 86400000) + 1;
  return `${[fmt(r.visit_date), a].filter(Boolean).join(" ")} → ${[fmt(r.left_date), l].filter(Boolean).join(" ")} (${days} gün)`;
}

// "14:30:00" -> "14:30"
export function shortTime(t: string | null | undefined): string {
  return t ? t.slice(0, 5) : "";
}

// A phone number from the free-text contact field, digits only, ready for a
// wa.me link. Turkish numbers written as 05xx… get the 90 country code.
export function whatsappNumber(contact: string | undefined): string {
  if (!contact) return "";
  const m = contact.match(/\+?\d[\d\s().-]{8,}\d/);
  if (!m) return "";
  let d = m[0].replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0") && d.length === 11) d = "90" + d.slice(1);
  if (d.length === 10 && d.startsWith("5")) d = "90" + d;
  return d;
}
