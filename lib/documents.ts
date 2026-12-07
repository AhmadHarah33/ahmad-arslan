// Documents: free-form text written in the app and exported as a PDF on the
// company letterhead. Shared by the screens, the server actions and the
// print page.

export interface DocumentRow {
  id: string;
  number: string | null;
  title: string;
  body: string;
  content: Record<string, unknown>;
  customer_id: string | null;
  shared: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export const DOCUMENT_COLUMNS =
  "id, number, title, body, content, customer_id, shared, created_by, created_at, updated_at";

export const MAX_DOC_TITLE = 200;
export const MAX_DOC_BODY = 100000;

// A short line for lists: the start of the plain text.
export function docExcerpt(body: string, max = 140): string {
  const plain = body.replace(/\s*\|\s*/g, " · ").replace(/\s+/g, " ").trim();
  return plain.length > max ? plain.slice(0, max - 1) + "…" : plain;
}
