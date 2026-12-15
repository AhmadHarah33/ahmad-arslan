import type { Task } from "@/lib/types";
import type { StringKey } from "@/lib/i18n/dictionary";
import { statusKey } from "@/lib/i18n/task-keys";

// The "what needs me now" cards at the top of Home. Each card only exists when
// there is something to do, and its link opens that exact thing (one job, one
// report, a filtered list) rather than a whole screen to search again.

export type ActionIcon =
  | "play"
  | "inbox"
  | "sign"
  | "draft"
  | "calendar"
  | "alert"
  | "parts"
  | "clock"
  | "edit"
  | "user"
  | "date"
  | "shield"
  | "box";

export type ActionTone = "progress" | "warn" | "stuck" | "done" | "neutral";

export interface ActionItem {
  key: string;
  icon: ActionIcon;
  tone: ActionTone;
  // Shown big on the left when there is more than one of something.
  n?: number;
  title: string;
  sub?: string;
  href: string;
}

// A report row as Home needs it (draft or waiting for the customer).
export interface OpenReport {
  id: string;
  task_id: string;
  status: "draft" | "awaiting_customer";
  engineer_id: string | null;
  engineers: { id?: string }[] | null;
  updated_at: string | null;
}

type T = (key: StringKey) => string;

const taskHref = (id: string) => `/tasks?task=${id}`;
const reportHref = (r: OpenReport) => `/tasks?task=${r.task_id}&report=${r.id}`;
const DAY = 86400000;

// "Medico Lab · Ankara" style second line for a job.
function jobSub(task: Task | undefined, customerName: (id: string | null) => string) {
  if (!task) return undefined;
  return customerName(task.customer_id) || undefined;
}

export function engineerActions(args: {
  t: T;
  profileId: string;
  tasks: Task[];
  reports: OpenReport[];
  customerName: (id: string | null) => string;
  visitToday: { agreement_id: string; name: string; sub: string } | null;
}): ActionItem[] {
  const { t, profileId, tasks, reports, customerName } = args;
  const mine = tasks.filter((x) => x.status !== "done" && x.assignees.some((a) => a.id === profileId));
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const items: ActionItem[] = [];

  // Jobs being worked on: straight back into them.
  for (const task of mine.filter((x) => x.status === "in_progress").slice(0, 2)) {
    items.push({
      key: `go-${task.id}`,
      icon: "play",
      tone: "progress",
      title: task.title,
      sub: [t(statusKey("in_progress")), jobSub(task, customerName)].filter(Boolean).join(" · "),
      href: taskHref(task.id),
    });
  }

  const stuck = mine.filter((x) => x.status === "stuck");
  if (stuck.length) {
    items.push({
      key: "stuck",
      icon: "alert",
      tone: "stuck",
      n: stuck.length,
      title: t("act.myStuck"),
      sub: stuck.length === 1 ? stuck[0].title : undefined,
      href: stuck.length === 1 ? taskHref(stuck[0].id) : "/tasks?filter=my_stuck",
    });
  }

  const mineReports = reports.filter(
    (r) => r.engineer_id === profileId || (r.engineers ?? []).some((e) => e?.id === profileId)
  );
  const drafts = mineReports.filter((r) => r.status === "draft");
  if (drafts.length) {
    items.push({
      key: "drafts",
      icon: "draft",
      tone: "warn",
      n: drafts.length,
      title: t("act.reportDrafts"),
      sub: byId.get(drafts[0].task_id)?.title,
      href: reportHref(drafts[0]),
    });
  }
  const unsigned = mineReports.filter((r) => r.status === "awaiting_customer");
  if (unsigned.length) {
    items.push({
      key: "unsigned",
      icon: "sign",
      tone: "warn",
      n: unsigned.length,
      title: t("act.awaitingSignature"),
      sub: byId.get(unsigned[0].task_id)?.title,
      href: reportHref(unsigned[0]),
    });
  }

  const fresh = mine.filter((x) => x.status === "todo");
  if (fresh.length) {
    items.push({
      key: "new",
      icon: "inbox",
      tone: "neutral",
      n: fresh.length,
      title: t("act.myNew"),
      sub: fresh.slice(0, 2).map((x) => x.title).join(" · "),
      href: fresh.length === 1 ? taskHref(fresh[0].id) : "/tasks?filter=my_new",
    });
  }

  if (args.visitToday) {
    items.push({
      key: "visit",
      icon: "calendar",
      tone: "done",
      title: `${t("eng.visitToday")}: ${args.visitToday.name}`,
      sub: args.visitToday.sub || undefined,
      href: `/agreements/${args.visitToday.agreement_id}/edit`,
    });
  }

  return items;
}

// Head and organizer: what is waiting on them to decide or to plan.
export function managerActions(args: {
  t: T;
  role: "head" | "organizer";
  today: string;
  tasks: Task[];
  overtimePending: number;
  customerEdits: number;
  salesToConfirm: number;
  warrantyEnding: number;
  oldReports: OpenReport[];
}): ActionItem[] {
  const { t, tasks } = args;
  const open = tasks.filter((x) => x.status !== "done");
  const items: ActionItem[] = [];

  const approvals = open.filter((x) => x.status === "pending_approval");
  if (approvals.length) {
    items.push({
      key: "approvals",
      icon: "parts",
      tone: "warn",
      n: approvals.length,
      title: t("act.partsApprovals"),
      sub: approvals.length === 1 ? approvals[0].title : undefined,
      href: approvals.length === 1 ? taskHref(approvals[0].id) : "/tasks?filter=approval",
    });
  }

  if (args.role === "head" && args.overtimePending) {
    items.push({
      key: "overtime",
      icon: "clock",
      tone: "warn",
      n: args.overtimePending,
      title: t("act.overtime"),
      href: "/overtime",
    });
  }

  if (args.customerEdits) {
    items.push({
      key: "edits",
      icon: "edit",
      tone: "warn",
      n: args.customerEdits,
      title: t("act.customerEdits"),
      href: "/customers?pending=1",
    });
  }

  if (args.salesToConfirm) {
    items.push({
      key: "sales",
      icon: "box",
      tone: "warn",
      n: args.salesToConfirm,
      title: t("act.salesToConfirm"),
      href: "/spare-parts?open=sales",
    });
  }

  const stuck = open.filter((x) => x.status === "stuck");
  if (stuck.length) {
    const oldest = Math.max(
      ...stuck.map((x) => Math.floor((Date.now() - new Date(x.created_at).getTime()) / DAY))
    );
    items.push({
      key: "stuck",
      icon: "alert",
      tone: "stuck",
      n: stuck.length,
      title: t("act.stuck"),
      sub: `${t("head.oldest")} ${oldest} ${t("head.days")}`,
      href: stuck.length === 1 ? taskHref(stuck[0].id) : "/tasks?filter=stuck",
    });
  }

  const unassigned = open.filter((x) => x.assignees.length === 0);
  if (unassigned.length) {
    items.push({
      key: "unassigned",
      icon: "user",
      tone: "neutral",
      n: unassigned.length,
      title: t("act.unassigned"),
      href: unassigned.length === 1 ? taskHref(unassigned[0].id) : "/tasks?filter=unassigned",
    });
  }

  // Reports a customer has not signed for three days: someone should chase.
  const slow = args.oldReports.filter(
    (r) => r.status === "awaiting_customer" && r.updated_at && Date.now() - new Date(r.updated_at).getTime() > 3 * DAY
  );
  if (slow.length) {
    items.push({
      key: "slow-sign",
      icon: "sign",
      tone: "neutral",
      n: slow.length,
      title: t("act.slowSignature"),
      href: `/tasks?task=${slow[0].task_id}&report=${slow[0].id}`,
    });
  }

  if (args.role === "organizer") {
    const noDue = open.filter((x) => !x.due_date && x.status !== "pending_approval");
    if (noDue.length) {
      items.push({
        key: "nodue",
        icon: "date",
        tone: "neutral",
        n: noDue.length,
        title: t("act.noDue"),
        href: "/tasks?filter=nodue",
      });
    }
    if (args.warrantyEnding) {
      items.push({
        key: "warranty",
        icon: "shield",
        tone: "neutral",
        n: args.warrantyEnding,
        title: t("act.warranty"),
        href: "/customers?warranty=1",
      });
    }
  }

  return items;
}
