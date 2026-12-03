"use server";

import { createHash } from "crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

// Public: the customer signs through the private link. No login, so this runs
// with the service role, and the token is the only key. Every check is done
// again here; the page having shown the form proves nothing.

export async function submitSignature(
  token: string,
  input: { accept: boolean; name: string; title: string; comment: string; signature: string | null }
) {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) {
    return { error: "Bağlantı geçersiz." };
  }
  const name = (input.name ?? "").trim().slice(0, 120);
  const title = (input.title ?? "").trim().slice(0, 120);
  const comment = (input.comment ?? "").trim().slice(0, 2000);
  if (!name) return { error: "Lütfen adınızı ve soyadınızı yazın." };
  if (input.accept) {
    const sig = input.signature ?? "";
    if (!sig.startsWith("data:image/png;base64,") || sig.length > 400_000) {
      return { error: "Lütfen imzanızı çizin." };
    }
  } else if (!comment) {
    return { error: "Lütfen neden imzalamadığınızı kısaca yazın." };
  }

  const admin = createAdminClient();
  const hash = createHash("sha256").update(token).digest("hex");
  const { data: row } = await admin
    .from("service_reports")
    .select("id, status, sign_token_expires_at")
    .eq("sign_token_hash", hash)
    .maybeSingle();
  if (!row) return { error: "Bağlantı geçersiz." };
  if (row.status !== "awaiting_customer") return { error: "Bu rapor zaten yanıtlandı." };
  if (!row.sign_token_expires_at || new Date(row.sign_token_expires_at) < new Date()) {
    return { error: "Bu bağlantının süresi doldu. Lütfen servis ekibimizden yeni bir bağlantı isteyin." };
  }

  const h = headers();
  const ip = (h.get("cf-connecting-ip") || h.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64);
  const agent = (h.get("user-agent") || "").slice(0, 300);

  const { error } = await admin
    .from("service_reports")
    .update({
      status: input.accept ? "signed" : "refused",
      customer_name: name,
      customer_title: title,
      customer_comment: comment,
      customer_signature: input.accept ? input.signature : null,
      customer_sign_method: "link",
      signer_ip: ip || null,
      signer_agent: agent || null,
    })
    .eq("id", row.id)
    .eq("status", "awaiting_customer");
  if (error) return { error: "Kaydedilemedi. Lütfen tekrar deneyin." };
  return { ok: true as const };
}
