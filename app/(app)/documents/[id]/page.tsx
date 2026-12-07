import { notFound } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { DOCUMENT_COLUMNS, type DocumentRow } from "@/lib/documents";
import DocumentEditor from "@/components/documents/document-editor";

export default async function DocumentPage({ params }: { params: { id: string } }) {
  const profile = await requireProfile();
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const supabase = createClient();
  const [{ data: doc }, { data: customers }] = await Promise.all([
    supabase.from("documents").select(DOCUMENT_COLUMNS).eq("id", params.id).maybeSingle(),
    supabase.from("customers").select("id, name").order("name"),
  ]);
  if (!doc) notFound();
  const d = doc as DocumentRow;
  let author = "";
  if (d.created_by && d.created_by !== profile.id) {
    const { data: p } = await supabase.from("profiles").select("full_name, first_name").eq("id", d.created_by).maybeSingle();
    author = (p as any)?.full_name || (p as any)?.first_name || "";
  }
  return (
    <DocumentEditor
      doc={d}
      canEdit={d.created_by === profile.id}
      author={author}
      customers={(customers ?? []) as { id: string; name: string }[]}
    />
  );
}
