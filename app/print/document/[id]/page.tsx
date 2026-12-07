import { createClient } from "@/lib/supabase/server";
import { DOCUMENT_COLUMNS, type DocumentRow } from "@/lib/documents";
import { generateHTML } from "@tiptap/html";
import { DOC_IMAGE_BUCKET, docExtensions, EMPTY_DOC, imagePaths, isDoc, withImageUrls } from "@/lib/doc-schema";
import { signStoragePaths } from "@/lib/report-photos";
import { stamp } from "@/components/reports/report-document";
import { formatDate } from "@/lib/dates";
import PrintTrigger from "../../task/[id]/print-trigger";

// A document on the company letterhead: what the PDF is made from.
export default async function PrintDocument({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { noprint?: string };
}) {
  const supabase = createClient();
  const [{ data: doc }, { data: settings }] = await Promise.all([
    supabase.from("documents").select(DOCUMENT_COLUMNS).eq("id", params.id).maybeSingle(),
    supabase.from("app_settings").select("company_name, company_phone, company_address").eq("id", 1).single(),
  ]);
  if (!doc) return <main className="p-10 text-center">Belge bulunamadı.</main>;
  const d = doc as DocumentRow;
  const s = (settings ?? {}) as { company_name?: string; company_phone?: string; company_address?: string };
  const company = s.company_name || "Mars Med Dent";
  // HTML only ever comes from the stored JSON through the editor's own
  // extensions (see lib/doc-schema.ts), so it holds nothing but the document.
  const content = isDoc(d.content) ? d.content : EMPTY_DOC;
  const urls = await signStoragePaths(supabase as any, DOC_IMAGE_BUCKET, imagePaths(content));
  const html = generateHTML(withImageUrls(content, urls), docExtensions());
  let customer = "";
  if (d.customer_id) {
    const { data: c } = await supabase.from("customers").select("name").eq("id", d.customer_id).maybeSingle();
    customer = (c as { name?: string } | null)?.name ?? "";
  }

  return (
    <main className="mx-auto max-w-3xl bg-white p-8 print:p-0">
      {searchParams?.noprint !== "1" && <PrintTrigger />}
      <article lang="tr" className="bg-white text-[#1f2430]">
        <header className="relative mb-6 flex items-start justify-between border-b-2 border-[#323490] pb-4">
          <span
            aria-hidden="true"
            className="absolute -bottom-[2px] left-0 h-[5px] w-14 bg-[#BED631] [print-color-adjust:exact]"
          />
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/mars-med-dent-logo.webp" alt={company} className="mb-1.5 h-11 w-auto" />
            {s.company_phone && <p className="text-sm">{s.company_phone}</p>}
            {s.company_address && <p className="text-sm">{s.company_address}</p>}
          </div>
          <div className="text-right text-sm">
            <p className="font-mono font-semibold text-[#323490]">{d.number}</p>
            <p>{formatDate(d.updated_at.slice(0, 10))}</p>
            {customer && <p className="mt-1 max-w-[220px] font-medium">{customer}</p>}
          </div>
        </header>

        {d.title && <h1 className="mb-4 text-2xl font-bold">{d.title}</h1>}
        <div className="doc-content" style={{ minHeight: 0 }} dangerouslySetInnerHTML={{ __html: html }} />

        <footer className="mt-10 border-t pt-3 text-xs text-gray-500">
          {company} · {d.number} · {stamp(d.updated_at)}
        </footer>
      </article>
    </main>
  );
}
