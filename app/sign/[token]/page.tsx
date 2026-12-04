import type { Metadata } from "next";
import { createHash } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { REPORT_COLUMNS, reportPhotoPaths, type ServiceReport } from "@/lib/reports";
import ReportDocument from "@/components/reports/report-document";
import { signReportPhotos } from "@/lib/report-photos";
import SignForm from "./sign-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Servis Raporu — Mars Med Dent",
  robots: { index: false, follow: false },
};

// The page a customer opens from the WhatsApp/e-mail link. No login: the token
// in the address is the key, looked up by its hash with the service role.
export default async function SignPage({ params }: { params: { token: string } }) {
  const token = params.token ?? "";
  const admin = createAdminClient();
  const hash = createHash("sha256").update(token).digest("hex");

  const [{ data }, { data: settings }] = await Promise.all([
    token.length >= 20 && token.length <= 100
      ? admin.from("service_reports").select(REPORT_COLUMNS).eq("sign_token_hash", hash).maybeSingle()
      : Promise.resolve({ data: null }),
    admin.from("app_settings").select("company_name, company_phone, company_address").eq("id", 1).single(),
  ]);
  const s = (settings ?? {}) as { company_name?: string; company_phone?: string; company_address?: string };
  const report = data as unknown as ServiceReport | null;
  const expired =
    !report?.sign_token_expires_at || new Date(report.sign_token_expires_at).getTime() < Date.now();

  if (!report || expired) {
    return (
      <Shell>
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
          <p className="text-lg font-semibold">Bu bağlantı artık geçerli değil</p>
          <p className="mt-2 text-sm text-gray-600">
            Bağlantının süresi dolmuş ya da yenisi gönderilmiş olabilir. Lütfen Mars Med Dent servis ekibiyle
            iletişime geçin{s.company_phone ? `: ${s.company_phone}` : "."}
          </p>
        </div>
      </Shell>
    );
  }

  const photoUrls = await signReportPhotos(admin, reportPhotoPaths(report));

  return (
    <Shell>
      <div className="mb-4 rounded-2xl bg-white p-4 text-sm text-gray-700 shadow-sm print:hidden">
        {report.status === "awaiting_customer" ? (
          <>
            <p className="text-base font-semibold text-gray-900">Servis raporunuz imzanızı bekliyor</p>
            <p className="mt-1">
              Lütfen aşağıdaki raporu okuyun. Her şey doğruysa en alttan ad-soyad yazıp imzanızı atın. Bir sorun
              varsa &quot;Onaylamıyorum&quot; seçeneğiyle nedenini yazabilirsiniz.
            </p>
          </>
        ) : report.status === "signed" ? (
          <p className="text-base font-semibold text-green-700">✓ Bu rapor imzalandı. Teşekkür ederiz.</p>
        ) : (
          <p className="text-base font-semibold text-gray-900">Bu rapor için yanıtınız alındı.</p>
        )}
      </div>

      <div className="rounded-2xl bg-white p-5 shadow-sm sm:p-8 print:p-0 print:shadow-none">
        <ReportDocument
          report={report}
          companyName={s.company_name || "Mars Med Dent"}
          companyPhone={s.company_phone}
          companyAddress={s.company_address}
          photoUrls={photoUrls}
        />
      </div>

      <div className="mt-4 print:hidden">
        <SignForm
          token={token}
          status={report.status}
          defaultName={report.customer_name || report.info?.contact_person || ""}
          defaultTitle={report.customer_title}
        />
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-[#f3f4f8] px-4 py-6 text-[#1f2430] print:bg-white print:p-0">
      <div className="mx-auto max-w-3xl">{children}</div>
    </main>
  );
}
