"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/auth";
import { isHead } from "@/lib/permissions";
import { OVERTIME_COLUMNS, spanMinutes, type OvertimeEntry, type OvertimePlace } from "@/lib/overtime";

export type OvertimeInput = {
  work_date: string;
  start_time: string;
  end_time: string;
  place: OvertimePlace;
  customer_id: string | null;
  note: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clean(i: OvertimeInput) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(i.work_date)) return { error: "Pick the day." };
  if (!/^\d{2}:\d{2}/.test(i.start_time) || !/^\d{2}:\d{2}/.test(i.end_time)) return { error: "Enter when you started and left." };
  if (spanMinutes(i.start_time, i.end_time) === 0) return { error: "Start and end can't be the same time." };
  if (!i.note.trim()) return { error: "Write what the extra time was for." };
  const place: OvertimePlace = i.place === "office" ? "office" : "site";
  return {
    row: {
      work_date: i.work_date,
      start_time: i.start_time.slice(0, 5),
      end_time: i.end_time.slice(0, 5),
      place,
      customer_id: place === "site" && i.customer_id && UUID.test(i.customer_id) ? i.customer_id : null,
      note: i.note.trim().slice(0, 2000),
    },
  };
}

export async function saveOvertime(id: string | null, input: OvertimeInput) {
  const profile = await getProfile();
  if (!profile) return { error: "Not signed in." };
  const c = clean(input);
  if ("error" in c) return { error: c.error };
  const supabase = createClient();
  const q = id
    ? supabase.from("overtime_entries").update(c.row).eq("id", id)
    : supabase.from("overtime_entries").insert({ ...c.row, profile_id: profile.id });
  const { data, error } = await q.select(OVERTIME_COLUMNS).single();
  if (error) return { error: error.message };
  revalidatePath("/overtime");
  return { ok: true as const, entry: data as OvertimeEntry };
}

export async function deleteOvertime(id: string) {
  const supabase = createClient();
  const { error, count } = await supabase.from("overtime_entries").delete({ count: "exact" }).eq("id", id);
  if (error) return { error: error.message };
  if (!count) return { error: "This entry can no longer be deleted." };
  revalidatePath("/overtime");
  return { ok: true as const };
}

// Head only: approve, reject (with a reason) or re-open an entry.
export async function decideOvertime(id: string, status: "approved" | "rejected" | "pending", note = "") {
  const profile = await getProfile();
  if (!isHead(profile)) return { error: "Only the head can approve extra hours." };
  if (status === "rejected" && !note.trim()) return { error: "Write why the hours are rejected." };
  const supabase = createClient();
  const { data, error } = await supabase
    .from("overtime_entries")
    .update({ status, decision_note: status === "rejected" ? note.trim().slice(0, 1000) : "" })
    .eq("id", id)
    .select(OVERTIME_COLUMNS)
    .single();
  if (error) return { error: error.message };
  revalidatePath("/overtime");
  return { ok: true as const, entry: data as OvertimeEntry };
}
