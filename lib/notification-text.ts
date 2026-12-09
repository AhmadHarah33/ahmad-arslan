import type { StringKey } from "@/lib/i18n/dictionary";

// One readable line for a bell notification, used by the bell and by the phone
// push, so both say the same thing. `title` is the data the database stored
// (a job title, a report number, a person's name).
export function notificationHeading(
  n: { kind: string; title: string },
  t: (key: StringKey) => string
): string {
  switch (n.kind) {
    case "report_signed":
      return `${n.title} · ${t("notif.reportSigned")}`;
    case "report_refused":
      return `${n.title} · ${t("notif.reportRefused")}`;
    case "report_reopened":
      return `${n.title} · ${t("notif.reportReopened")}`;
    case "overtime_new":
      return `${n.title} · ${t("notif.overtimeNew")}`;
    case "overtime_approved":
      return `${t("notif.overtimeApproved")} · ${n.title}`;
    case "overtime_rejected":
      return `${t("notif.overtimeRejected")} · ${n.title}`;
    case "task_assigned":
      return `${t("notif.taskAssigned")}: ${n.title}`;
    case "parts_approval":
      return `${n.title} · ${t("notif.partsApproval")}`;
    case "parts_approved":
      return `${t("notif.partsApproved")} · ${n.title}`;
    case "parts_returned":
      return `${t("notif.partsReturned")} · ${n.title}`;
    default:
      return n.title;
  }
}

// Red for bad news, amber for "needs you", green for good news.
export function notificationTone(kind: string): "stuck" | "warn" | "done" {
  if (kind === "report_refused" || kind === "overtime_rejected" || kind === "parts_returned") return "stuck";
  if (kind === "overtime_new" || kind === "report_reopened" || kind === "task_assigned" || kind === "parts_approval")
    return "warn";
  return "done";
}

// Where tapping it should go.
export function notificationUrl(n: { kind: string; task_id: string | null }): string {
  if (n.kind.startsWith("overtime_")) return "/overtime";
  if (n.task_id) return `/tasks?task=${n.task_id}`;
  return "/";
}
