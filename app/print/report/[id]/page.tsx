import { createClient } from "@/lib/supabase/server";
import { REPORT_COLUMNS, reportPhotoPaths, type ServiceReport } from "@/lib/reports";
import { signReportPhotos } from "@/lib/report-photos";
import ReportDocument from "@/components/reports/report-document";
import PrintTrigger from "../../task/[id]/print-trigger";

export default async function PrintReport({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { noprint?: string };
}) {
  const supabase = createClient();
  const [{ data: report }, { data: settings }] = await Promise.all([
    supabase.from("service_reports").select(REPORT_COLUMNS).eq("id", params.id).single(),
    supabase.from("app_settings").select("company_name, company_phone, company_address").eq("id", 1).single(),
  ]);
  if (!report) return <main className="p-10 text-center">Rapor bulunamadı.</main>;
  const photoUrls = await signReportPhotos(supabase as any, reportPhotoPaths(report as unknown as ServiceReport));
  const s = (settings ?? {}) as { company_name?: string; company_phone?: string; company_address?: string };

  return (
    <main className="mx-auto max-w-3xl bg-white p-8 print:p-0">
      {searchParams?.noprint !== "1" && <PrintTrigger />}
      <ReportDocument
        report={report as unknown as ServiceReport}
        companyName={s.company_name || "Mars Med Dent"}
        companyPhone={s.company_phone}
        companyAddress={s.company_address}
        photoUrls={photoUrls}
      />
    </main>
  );
}
