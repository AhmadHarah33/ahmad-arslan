"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/auth";
import { isHead } from "@/lib/permissions";
import {
  TEMPLATE_COLUMNS,
  TEMPLATE_KINDS,
  MODEL_KINDS,
  cleanTemplate,
  type ReportTemplate,
  type TemplateField,
  type TemplateKind,
} from "@/lib/reports";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function headOnly() {
  const profile = await getProfile();
  return isHead(profile) ? null : { error: "Only the head can change report templates." };
}

export type TemplateInput = {
  kind: TemplateKind;
  name: string;
  fields: TemplateField[];
  checklist: string[];
  model_ids: string[];
};

// Create (id = null) or update a template. Reports already written keep their
// own copy, so this only changes reports started from now on.
export async function saveTemplate(id: string | null, input: TemplateInput) {
  const denied = await headOnly();
  if (denied) return denied;
  if (!TEMPLATE_KINDS.includes(input.kind)) return { error: "Unknown report type." };
  const clean = cleanTemplate(input);
  if (!clean.name) return { error: "Give the template a name." };
  const row = {
    kind: input.kind,
    ...clean,
    model_ids: MODEL_KINDS.includes(input.kind) ? Array.from(new Set((input.model_ids ?? []).filter((m) => UUID.test(m)))) : [],
  };
  const supabase = createClient();
  const q = id
    ? supabase.from("report_templates").update(row).eq("id", id)
    : supabase.from("report_templates").insert({ ...row, position: Date.now() % 1_000_000 });
  const { data, error } = await q.select(TEMPLATE_COLUMNS).single();
  if (error) return { error: error.message };
  revalidatePath("/report-templates");
  return { ok: true as const, template: data as ReportTemplate };
}

export async function deleteTemplate(id: string) {
  const denied = await headOnly();
  if (denied) return denied;
  const supabase = createClient();
  const { data: row } = await supabase.from("report_templates").select("kind").eq("id", id).single();
  if (!row) return { error: "Template not found." };
  const { count } = await supabase
    .from("report_templates")
    .select("id", { count: "exact", head: true })
    .eq("kind", row.kind);
  if ((count ?? 0) <= 1) return { error: "Each report type needs at least one template." };
  const { error } = await supabase.from("report_templates").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/report-templates");
  return { ok: true as const };
}
