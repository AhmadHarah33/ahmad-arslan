import type { SupabaseClient } from "@supabase/supabase-js";
import { REPORT_PHOTO_BUCKET } from "@/lib/reports";

// Short-lived links for a report's photos (path -> URL). Works with the
// browser client and the server/admin clients alike.
//
// On the server the clients talk to Supabase over the internal address, so
// the links they sign point there too; browsers (and the customer's phone)
// need the public address, so the origin is swapped back.
export async function signReportPhotos(
  supabase: SupabaseClient,
  paths: string[],
  seconds = 60 * 60
): Promise<Record<string, string>> {
  return signStoragePaths(supabase, REPORT_PHOTO_BUCKET, paths, seconds);
}

// The same for any private bucket (document images…).
export async function signStoragePaths(
  supabase: SupabaseClient,
  bucket: string,
  paths: string[],
  seconds = 60 * 60
): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, seconds);
  const publicUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const out: Record<string, string> = {};
  for (const row of data ?? []) {
    if (!row.path || !row.signedUrl) continue;
    let url = row.signedUrl;
    try {
      const u = new URL(url);
      if (publicUrl && typeof window === "undefined") {
        // Rebuild on the public origin (setting .host alone keeps the
        // internal port).
        url = new URL(publicUrl).origin + u.pathname + u.search;
      }
    } catch {
      /* relative or odd URL: leave it */
    }
    out[row.path] = url;
  }
  return out;
}
