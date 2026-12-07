"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/auth";
import { DOCUMENT_COLUMNS, MAX_DOC_BODY, MAX_DOC_TITLE, type DocumentRow } from "@/lib/documents";
import { DOC_IMAGE_BUCKET, docPlainText, EMPTY_DOC, sanitizeDoc } from "@/lib/doc-schema";

// The database policies are the real lock (only the writer edits or deletes;
// others read a document only when it is shared). These turn refusals into
// readable messages.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DocumentInput {
  title: string;
  // The editor's JSON as text (its objects can't be passed as they are).
  content: string;
  customer_id: string | null;
  shared: boolean;
}

export async function createDocument(customerId?: string | null) {
  const profile = await getProfile();
  if (!profile) return { error: "Not signed in." };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("documents")
    .insert({ title: "", body: "", content: EMPTY_DOC, customer_id: customerId && UUID.test(customerId) ? customerId : null })
    .select(DOCUMENT_COLUMNS)
    .single();
  if (error) return { error: error.message };
  revalidatePath("/documents");
  return { ok: true as const, document: data as DocumentRow };
}

export async function saveDocument(id: string, input: DocumentInput) {
  if (!UUID.test(id)) return { error: "Document not found." };
  if (typeof input.content !== "string" || input.content.length > 2_000_000) {
    return { error: "This document is too long." };
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(input.content);
  } catch {
    return { error: "The document could not be read." };
  }
  const content = sanitizeDoc(parsed, id);
  const body = docPlainText(content);
  if (body.length > MAX_DOC_BODY || JSON.stringify(content).length > 1900000) {
    return { error: "This document is too long." };
  }
  const customer = input.customer_id && UUID.test(input.customer_id) ? input.customer_id : null;
  const supabase = createClient();
  const { data, error } = await supabase
    .from("documents")
    .update({
      title: String(input.title ?? "").slice(0, MAX_DOC_TITLE),
      body,
      content,
      customer_id: customer,
      shared: !!input.shared,
    })
    .eq("id", id)
    .select("updated_at")
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "Only the writer can change this document." };
  return { ok: true as const, updated_at: (data as { updated_at: string }).updated_at };
}

export async function deleteDocument(id: string) {
  if (!UUID.test(id)) return { error: "Document not found." };
  const supabase = createClient();
  // Its images first (the storage rules need the document to still exist).
  const { data: files } = await supabase.storage.from(DOC_IMAGE_BUCKET).list(id, { limit: 1000 });
  if (files?.length) {
    await supabase.storage.from(DOC_IMAGE_BUCKET).remove(files.map((f) => `${id}/${f.name}`));
  }
  const { error, count } = await supabase.from("documents").delete({ count: "exact" }).eq("id", id);
  if (error) return { error: error.message };
  if (!count) return { error: "Only the writer can delete this document." };
  revalidatePath("/documents");
  return { ok: true as const };
}
