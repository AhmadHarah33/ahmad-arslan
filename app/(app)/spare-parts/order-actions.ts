"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/auth";
import { isManager } from "@/lib/permissions";

// The database policies already restrict order lists to head/organizer; the
// check here just turns that into a readable message instead of an RLS error.
async function requireManager() {
  const profile = await getProfile();
  return isManager(profile);
}

// How many pieces of a line are claimed under warranty: 0 up to the quantity.
function clampWarranty(w: number | undefined, quantity: number): number {
  const n = Math.floor(Number(w) || 0);
  return Math.max(0, Math.min(quantity, n));
}

export async function saveOrderList(input: {
  company_id: string;
  supplier: string;
  notes: string;
  lines: { spare_part_id: string; quantity: number; warranty_quantity?: number }[];
}): Promise<{ ok?: boolean; id?: string; error?: string }> {
  if (!(await requireManager())) return { error: "Only managers can create order lists." };
  const lines = input.lines.filter((l) => Number.isInteger(l.quantity) && l.quantity > 0);
  if (lines.length === 0) return { error: "Pick at least one part with a quantity." };

  const supabase = createClient();
  const [{ data: parts, error: partsErr }, { data: company }] = await Promise.all([
    supabase
      .from("spare_parts")
      .select("id, company_id, name, part_number, spare_part_photos(storage_path, created_at)")
      .in(
        "id",
        lines.map((l) => l.spare_part_id)
      ),
    supabase.from("companies").select("id, name").eq("id", input.company_id).single(),
  ]);
  if (partsErr) return { error: partsErr.message };
  if (!company) return { error: "Brand not found." };

  // One list is one brand: refuse a mixed selection even if the UI let it by.
  const byId = new Map((parts ?? []).map((p) => [p.id as string, p]));
  if (byId.size !== new Set(lines.map((l) => l.spare_part_id)).size) {
    return { error: "Some of the selected parts no longer exist." };
  }
  if ([...byId.values()].some((p) => p.company_id !== input.company_id)) {
    return { error: "An order list can only hold parts from one brand." };
  }

  const { data: order, error } = await supabase
    .from("order_lists")
    .insert({
      company_id: company.id,
      company_name: company.name,
      supplier: input.supplier.trim(),
      notes: input.notes.trim(),
    })
    .select("id")
    .single();
  if (error) return { error: error.message };

  const { error: itemsErr } = await supabase.from("order_list_items").insert(
    lines.map((l, i) => {
      const p = byId.get(l.spare_part_id)!;
      const photos = ((p.spare_part_photos ?? []) as { storage_path: string; created_at: string }[])
        .slice()
        .sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
      return {
        order_list_id: order.id,
        spare_part_id: p.id,
        position: i,
        part_number: p.part_number,
        name: p.name,
        quantity: l.quantity,
        warranty_quantity: clampWarranty(l.warranty_quantity, l.quantity),
        photo_path: photos[0]?.storage_path ?? null,
      };
    })
  );
  if (itemsErr) {
    // Don't leave an empty, numbered list behind.
    await supabase.from("order_lists").delete().eq("id", order.id);
    return { error: itemsErr.message };
  }

  revalidatePath("/spare-parts");
  return { ok: true, id: order.id as string };
}

export type OrderListRow = {
  id: string;
  number: number;
  company_name: string;
  supplier: string;
  created_at: string;
  lines: number;
  pieces: number;
  warranty: number;
};

export async function listOrderLists(): Promise<{ rows: OrderListRow[]; error?: string }> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("order_lists")
    .select("id, number, company_name, supplier, created_at, order_list_items(quantity, warranty_quantity)")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return { rows: [], error: error.message };
  return {
    rows: (data ?? []).map((o) => {
      const items = (o.order_list_items ?? []) as { quantity: number; warranty_quantity: number }[];
      return {
        id: o.id,
        number: Number(o.number),
        company_name: o.company_name,
        supplier: o.supplier,
        created_at: o.created_at,
        lines: items.length,
        pieces: items.reduce((s, i) => s + i.quantity, 0),
        warranty: items.reduce((s, i) => s + (i.warranty_quantity ?? 0), 0),
      };
    }),
  };
}

export async function deleteOrderList(id: string) {
  if (!(await requireManager())) return { error: "Only managers can delete order lists." };
  const supabase = createClient();
  const { error } = await supabase.from("order_lists").delete().eq("id", id);
  if (error) return { error: error.message };
  return { ok: true };
}

export type OrderListItemRow = {
  id: string;
  spare_part_id: string | null;
  part_number: string;
  name: string;
  quantity: number;
  warranty_quantity: number;
};

export type OrderListDetail = {
  id: string;
  number: number;
  company_id: string | null;
  company_name: string;
  supplier: string;
  notes: string;
  items: OrderListItemRow[];
};

export async function getOrderList(id: string): Promise<{ order?: OrderListDetail; error?: string }> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("order_lists")
    .select(
      "id, number, company_id, company_name, supplier, notes, order_list_items(id, spare_part_id, part_number, name, quantity, warranty_quantity, position)"
    )
    .eq("id", id)
    .maybeSingle();
  if (error) return { error: error.message };
  if (!data) return { error: "Order list not found." };
  const items = ((data.order_list_items ?? []) as (OrderListItemRow & { position: number })[])
    .slice()
    .sort((a, b) => a.position - b.position)
    .map(({ position: _p, ...it }) => it);
  return {
    order: {
      id: data.id,
      number: Number(data.number),
      company_id: data.company_id,
      company_name: data.company_name,
      supplier: data.supplier ?? "",
      notes: data.notes ?? "",
      items,
    },
  };
}

// Edit a saved list in place: same number, same lines (their saved part name,
// number and photo stay as they were, even if the part was changed or deleted
// since), new quantities, removed lines, and new parts of the same brand.
// Kept lines are updated and new ones added before removed ones go, so a
// failure half way never leaves the list empty.
export async function updateOrderList(
  id: string,
  input: {
    supplier: string;
    notes: string;
    lines: (
      | { item_id: string; quantity: number; warranty_quantity?: number }
      | { spare_part_id: string; quantity: number; warranty_quantity?: number }
    )[];
  }
): Promise<{ ok?: boolean; error?: string }> {
  if (!(await requireManager())) return { error: "Only managers can edit order lists." };
  const lines = input.lines.filter(
    (l) => Number.isInteger(l.quantity) && l.quantity > 0 && l.quantity <= 100000
  );
  if (lines.length === 0) return { error: "An order list needs at least one part." };

  const supabase = createClient();
  const { data: order, error: orderErr } = await supabase
    .from("order_lists")
    .select("id, company_id, order_list_items(id, spare_part_id)")
    .eq("id", id)
    .maybeSingle();
  if (orderErr) return { error: orderErr.message };
  if (!order) return { error: "Order list not found." };

  const existing = (order.order_list_items ?? []) as { id: string; spare_part_id: string | null }[];
  const existingIds = new Set(existing.map((i) => i.id));
  const kept = lines.filter((l): l is { item_id: string; quantity: number; warranty_quantity?: number } => "item_id" in l);
  const added = lines.filter(
    (l): l is { spare_part_id: string; quantity: number; warranty_quantity?: number } => "spare_part_id" in l
  );
  if (kept.some((l) => !existingIds.has(l.item_id))) {
    return { error: "This order list was changed meanwhile. Close it and open it again." };
  }

  // New parts: same brand only, and not already on the list.
  const onList = new Set(
    existing.filter((i) => kept.some((k) => k.item_id === i.id)).map((i) => i.spare_part_id)
  );
  if (added.some((a) => onList.has(a.spare_part_id))) {
    return { error: "That part is already on the list." };
  }
  type PartRow = {
    id: string;
    company_id: string;
    name: string;
    part_number: string;
    spare_part_photos: { storage_path: string; created_at: string }[] | null;
  };
  let partsById = new Map<string, PartRow>();
  if (added.length) {
    const { data: parts, error: partsErr } = await supabase
      .from("spare_parts")
      .select("id, company_id, name, part_number, spare_part_photos(storage_path, created_at)")
      .in(
        "id",
        added.map((a) => a.spare_part_id)
      );
    if (partsErr) return { error: partsErr.message };
    partsById = new Map(((parts ?? []) as PartRow[]).map((p) => [p.id, p]));
    if (partsById.size !== new Set(added.map((a) => a.spare_part_id)).size) {
      return { error: "Some of the selected parts no longer exist." };
    }
    if ([...partsById.values()].some((p) => p.company_id !== order.company_id)) {
      return { error: "An order list can only hold parts from one brand." };
    }
  }

  const { error: headErr } = await supabase
    .from("order_lists")
    .update({ supplier: input.supplier.trim(), notes: input.notes.trim() })
    .eq("id", id);
  if (headErr) return { error: headErr.message };

  // Order on the list follows the order sent.
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!("item_id" in l)) continue;
    const { error } = await supabase
      .from("order_list_items")
      .update({
        quantity: l.quantity,
        warranty_quantity: clampWarranty(l.warranty_quantity, l.quantity),
        position: i,
      })
      .eq("id", l.item_id)
      .eq("order_list_id", id);
    if (error) return { error: error.message };
  }

  const newRows = lines.flatMap((l, i) => {
    if (!("spare_part_id" in l)) return [];
    const p = partsById.get(l.spare_part_id)!;
    const photos = (p.spare_part_photos ?? [])
      .slice()
      .sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    return [
      {
        order_list_id: id,
        spare_part_id: p.id,
        position: i,
        part_number: p.part_number,
        name: p.name,
        quantity: l.quantity,
        warranty_quantity: clampWarranty(l.warranty_quantity, l.quantity),
        photo_path: photos[0]?.storage_path ?? null,
      },
    ];
  });
  if (newRows.length) {
    const { error } = await supabase.from("order_list_items").insert(newRows);
    if (error) return { error: error.message };
  }

  const removed = existing.filter((i) => !kept.some((k) => k.item_id === i.id)).map((i) => i.id);
  if (removed.length) {
    const { error } = await supabase
      .from("order_list_items")
      .delete()
      .in("id", removed)
      .eq("order_list_id", id);
    if (error) return { error: error.message };
  }

  revalidatePath("/spare-parts");
  return { ok: true };
}
