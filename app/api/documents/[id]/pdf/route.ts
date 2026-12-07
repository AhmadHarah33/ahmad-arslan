import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { renderPdf } from "@/lib/pdf.server";

// Same approach as the service report PDF: the headless browser prints this
// app's own /print page with the caller's session.
function internalOrigin(req: NextRequest): string {
  if (process.env.APP_INTERNAL_URL) return process.env.APP_INTERNAL_URL;
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  return `${proto}://${host}`;
}

function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: doc } = await supabase.from("documents").select("id, number, title").eq("id", params.id).maybeSingle();
  if (!doc) return NextResponse.json({ error: "Document not found." }, { status: 404 });

  try {
    const pdf = await renderPdf(`${internalOrigin(req)}/print/document/${params.id}?noprint=1`, req.headers.get("cookie") ?? undefined);
    const safeTitle = String(doc.title || "")
      .replace(/[\/:*?"<>|\r\n]+/g, " ")
      .trim()
      .slice(0, 80);
    const filename = `${[doc.number, safeTitle].filter(Boolean).join(" ") || "belge"}.pdf`;
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(filename),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not render the PDF.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
