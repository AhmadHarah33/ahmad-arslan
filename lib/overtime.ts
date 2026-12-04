// Extra work hours (fazla mesai): shared types and helpers.

export type OvertimeStatus = "pending" | "approved" | "rejected";
export type OvertimePlace = "site" | "office";

export interface OvertimeEntry {
  id: string;
  profile_id: string;
  work_date: string;
  start_time: string;
  end_time: string;
  minutes: number;
  place: OvertimePlace;
  customer_id: string | null;
  note: string;
  status: OvertimeStatus;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string;
  created_at: string;
}

export const OVERTIME_COLUMNS =
  "id, profile_id, work_date, start_time, end_time, minutes, place, customer_id, note, status, decided_by, decided_at, decision_note, created_at";

// Same rule as the database: an end earlier than the start means past midnight.
export function spanMinutes(start: string, end: string): number {
  const m = (t: string) => {
    const [h, mm] = t.split(":").map(Number);
    return h * 60 + mm;
  };
  if (!/^\d{2}:\d{2}/.test(start) || !/^\d{2}:\d{2}/.test(end)) return 0;
  return (m(end) - m(start) + 1440) % 1440;
}

// 450 -> "7:30"
export function hm(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}
