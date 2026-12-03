import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isHead } from "@/lib/permissions";
import { TEMPLATE_COLUMNS, type ReportTemplate } from "@/lib/reports";
import TemplateEditor from "@/components/reports/template-editor";

export default async function ReportTemplatesPage() {
  const profile = await requireProfile();
  if (!isHead(profile)) redirect("/");
  const supabase = createClient();
  const [{ data: templates }, { data: models }] = await Promise.all([
    supabase.from("report_templates").select(TEMPLATE_COLUMNS).order("position").order("name"),
    supabase.from("machine_models").select("id, name, company:company_id(name)").order("name"),
  ]);

  return (
    <TemplateEditor
      initial={(templates ?? []) as ReportTemplate[]}
      models={(models ?? []).map((m: any) => ({
        id: m.id as string,
        name: m.name as string,
        brand: (m.company?.name as string) ?? "",
      }))}
    />
  );
}
