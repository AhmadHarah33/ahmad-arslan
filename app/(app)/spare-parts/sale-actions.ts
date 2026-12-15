"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/auth";
import { isHead, isManager } from "@/lib/permissions";

// Selling parts is head + organizer only. The database enforces it (RLS and
// save_part_sale); this just gives a readable message instead of an RLS error.
async function requireManager() {
  return isManager(await getProfile());
}

export type Currency = "TRY" | "EUR";

export type BuyerSuggestion = {
  kind: "customer" | "buyer";
  id: string;
  name: string;
  phone: string;
  company: string;
  address: string;
};

// The "who bought it" box: old customers and earlier buyers, side by side.
export async function searchBuyers(q: string): Promise<BuyerSuggestion[]> {
  if (!(await requireManager())) return [];
  const term = q.trim().replace(/[%,()]/g, " ");
  if (term.length < 1) return [];
  const supabase = createClient();
  const [cust, buy] = await Promise.all([
    supabase
      .from("customers")
      .select("id, name, location, contact_person, contact_info")
      .eq("is_approved", true)
      .or(`name.ilike.%${term}%,contact_person.ilike.%${term}%,contact_info.ilike.%${term}%`)
      .order("name")
      .limit(6),
    supabase
      .from("buyers")
      .select("id, name, phone, company, address")
      .or(`name.ilike.%${term}%,phone.ilike.%${term}%,company.ilike.%${term}%`)
      .order("name")
      .limit(6),
  ]);
  const customers: BuyerSuggestion[] = (cust.data ?? []).map((c) => ({
    kind: "customer",
    id: c.id as string,
    name: (c.name as string) ?? "",
    phone: (c.contact_info as string) ?? "",
    company: "",
    address: (c.location as string) ?? "",
  }));
  const buyers: BuyerSuggestion[] = (buy.data ?? []).map((b) => ({
    kind: "buyer",
    id: b.id as string,
    name: b.name as string,
    phone: (b.phone as string) ?? "",
    company: (b.company as string) ?? "",
    address: (b.address as string) ?? "",
  }));
  return [...buyers, ...customers];
}

export type SaleLineInput = {
  spare_part_id: string;
  quantity: number;
  unit_price: number;
  warranty: boolean;
};

export type SaleInput = {
  id?: string;
  customer_id: string | null;
  buyer_id: string | null;
  name: string;
  phone: string;
  company: string;
  address: string;
  currency: Currency;
  notes: string;
  lines: SaleLineInput[];
};

// One database call = one transaction: buyer, sale, lines and stock together.
// A sale bigger than the stock is refused and nothing is saved.
export async function saveSale(input: SaleInput): Promise<{ ok?: boolean; id?: string; error?: string }> {
  if (!(await requireManager())) return { error: "Only the head or the organizer can sell parts." };
  const lines = input.lines.filter((l) => Number.isInteger(l.quantity) && l.quantity > 0);
  if (lines.length === 0) return { error: "Pick at least one part with a quantity." };
  if (!input.name.trim()) return { error: "Buyer name is required." };
  if (input.currency !== "TRY" && input.currency !== "EUR") return { error: "Pick a currency." };

  const supabase = createClient();
  const { data, error } = await supabase.rpc("save_part_sale", {
    p_id: input.id ?? null,
    p_customer_id: input.customer_id,
    p_buyer_id: input.buyer_id,
    p_name: input.name,
    p_phone: input.phone,
    p_company: input.company,
    p_address: input.address,
    p_currency: input.currency,
    p_notes: input.notes,
    p_lines: lines.map((l) => ({
      spare_part_id: l.spare_part_id,
      quantity: l.quantity,
      unit_price: Math.max(0, Number(l.unit_price) || 0),
      warranty: !!l.warranty,
    })),
  });
  if (error) return { error: error.message };
  revalidatePath("/spare-parts");
  revalidatePath("/");
  return { ok: true, id: data as string };
}

export type SaleRow = {
  id: string;
  number: string;
  buyer_name: string;
  created_at: string;
  currency: Currency;
  lines: number;
  pieces: number;
  total: number;
  confirmed_at: string | null;
};

export async function listSales(): Promise<{ rows: SaleRow[]; error?: string }> {
  if (!(await requireManager())) return { rows: [], error: "Not allowed." };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("part_sales")
    .select(
      "id, number, buyer_name, created_at, currency, accountant_confirmed_at, part_sale_items(quantity, unit_price, warranty)"
    )
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return { rows: [], error: error.message };
  return {
    rows: (data ?? []).map((s) => {
      const items = (s.part_sale_items ?? []) as { quantity: number; unit_price: number; warranty: boolean }[];
      return {
        id: s.id as string,
        number: s.number as string,
        buyer_name: s.buyer_name as string,
        created_at: s.created_at as string,
        currency: s.currency as Currency,
        lines: items.length,
        pieces: items.reduce((n, i) => n + i.quantity, 0),
        total: items.reduce((n, i) => n + (i.warranty ? 0 : i.quantity * Number(i.unit_price)), 0),
        confirmed_at: (s.accountant_confirmed_at as string | null) ?? null,
      };
    }),
  };
}

export type SaleDetail = {
  id: string;
  number: string;
  customer_id: string | null;
  buyer_id: string | null;
  buyer_name: string;
  buyer_phone: string;
  buyer_company: string;
  buyer_address: string;
  currency: Currency;
  notes: string;
  confirmed_at: string | null;
  items: {
    id: string;
    spare_part_id: string | null;
    part_number: string;
    name: string;
    quantity: number;
    unit_price: number;
    warranty: boolean;
  }[];
};

export async function getSale(id: string): Promise<{ sale?: SaleDetail; error?: string }> {
  if (!(await requireManager())) return { error: "Not allowed." };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("part_sales")
    .select(
      "id, number, customer_id, buyer_id, buyer_name, buyer_phone, buyer_company, buyer_address, currency, notes, accountant_confirmed_at, part_sale_items(id, spare_part_id, part_number, name, quantity, unit_price, warranty, position)"
    )
    .eq("id", id)
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "Sale not found." };
  const items = ((data.part_sale_items ?? []) as (SaleDetail["items"][number] & { position: number })[])
    .slice()
    .sort((a, b) => a.position - b.position)
    .map(({ position: _p, ...it }) => ({ ...it, unit_price: Number(it.unit_price) }));
  return {
    sale: {
      id: data.id as string,
      number: data.number as string,
      customer_id: data.customer_id as string | null,
      buyer_id: data.buyer_id as string | null,
      buyer_name: data.buyer_name as string,
      buyer_phone: data.buyer_phone as string,
      buyer_company: data.buyer_company as string,
      buyer_address: data.buyer_address as string,
      currency: data.currency as Currency,
      notes: (data.notes as string) ?? "",
      confirmed_at: (data.accountant_confirmed_at as string | null) ?? null,
      items,
    },
  };
}

// "Did you confirm this removal with the accountant?" Yes / undo. The database
// stamps who and when; once confirmed only the head can undo or change it.
export async function setSaleConfirmed(id: string, confirmed: boolean): Promise<{ ok?: boolean; error?: string }> {
  const profile = await getProfile();
  if (!isManager(profile)) return { error: "Not allowed." };
  if (!confirmed && !isHead(profile)) return { error: "Only the head can undo a confirmation." };
  const supabase = createClient();
  const { error } = await supabase
    .from("part_sales")
    .update({ accountant_confirmed_at: confirmed ? new Date().toISOString() : null })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/");
  return { ok: true };
}

// Deleting a sale puts its parts back in stock (database trigger).
export async function deleteSale(id: string): Promise<{ ok?: boolean; error?: string }> {
  if (!(await requireManager())) return { error: "Not allowed." };
  const supabase = createClient();
  const { error } = await supabase.from("part_sales").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/spare-parts");
  revalidatePath("/");
  return { ok: true };
}

// Sales still waiting for the accountant: the dot on the button.
export async function openSalesCount(): Promise<number> {
  if (!(await requireManager())) return 0;
  const supabase = createClient();
  const { count } = await supabase
    .from("part_sales")
    .select("id", { count: "exact", head: true })
    .is("accountant_confirmed_at", null);
  return count ?? 0;
}
