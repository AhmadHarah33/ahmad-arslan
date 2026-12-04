import { requireProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isHead } from "@/lib/permissions";
import { OVERTIME_COLUMNS, type OvertimeEntry } from "@/lib/overtime";
import OvertimeView from "@/components/overtime/overtime-view";

export default async function OvertimePage() {
  const profile = await requireProfile();
  const head = isHead(profile);
  const supabase = createClient();
  // The last 13 months; the screen pages through them by month.
  const since = new Date();
  since.setMonth(since.getMonth() - 12, 1);
  const [{ data: entries }, { data: people }, { data: customers }] = await Promise.all([
    supabase
      .from("overtime_entries")
      .select(OVERTIME_COLUMNS)
      .gte("work_date", since.toISOString().slice(0, 10))
      .order("work_date", { ascending: false })
      .order("start_time", { ascending: false }),
    supabase.from("profiles").select("id, full_name, first_name, avatar_path").order("full_name"),
    supabase.from("customers").select("id, name").order("name"),
  ]);

  return (
    <OvertimeView
      me={profile.id}
      isHead={head}
      initial={(entries ?? []) as OvertimeEntry[]}
      people={(people ?? []).map((p: any) => ({
        id: p.id as string,
        name: (p.full_name || p.first_name || "?") as string,
        avatar_path: (p.avatar_path ?? null) as string | null,
      }))}
      customers={(customers ?? []) as { id: string; name: string }[]}
    />
  );
}
