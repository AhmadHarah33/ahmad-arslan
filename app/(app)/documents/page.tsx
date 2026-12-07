import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { DOCUMENT_COLUMNS, type DocumentRow } from "@/lib/documents";
import DocumentsView from "@/components/documents/documents-view";

// Everyone: their own documents, and the ones others shared with the team.
export default async function DocumentsPage() {
  const profile = await requireProfile();
  const supabase = createClient();
  const [{ data: docs }, { data: people }, { data: customers }] = await Promise.all([
    supabase.from("documents").select(DOCUMENT_COLUMNS).order("updated_at", { ascending: false }).limit(1000),
    supabase.from("profiles").select("id, full_name, first_name, avatar_path"),
    supabase.from("customers").select("id, name").order("name"),
  ]);
  return (
    <DocumentsView
      me={profile.id}
      initial={(docs ?? []) as DocumentRow[]}
      people={(people ?? []).map((p: any) => ({
        id: p.id as string,
        name: (p.full_name || p.first_name || "?") as string,
        avatar_path: (p.avatar_path ?? null) as string | null,
      }))}
      customers={(customers ?? []) as { id: string; name: string }[]}
    />
  );
}
