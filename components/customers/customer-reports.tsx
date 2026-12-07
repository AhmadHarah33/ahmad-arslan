"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { SkeletonRows } from "@/components/skeleton";
import { StatusChip } from "@/components/reports/task-reports";
import { formatDate } from "@/lib/dates";
import { useT } from "@/lib/i18n/provider";
import { engineerNames, reportTitle, type ReportInfo, type ServiceReport, type TemplateSnapshot } from "@/lib/reports";

type Row = {
  id: string;
  task_id: string;
  number: string | null;
  status: ServiceReport["status"];
  visit_date: string;
  template: TemplateSnapshot;
  info: ReportInfo;
  engineer_name: string;
  engineers: ServiceReport["engineers"];
};

const machineOf = (r: Row) => [r.info?.brand, r.info?.model].filter(Boolean).join(" ");

// Read-only: every service report written for this customer, across all their
// tasks, newest first. Reports are still made inside a task.
export default function CustomerReports({ customerId }: { customerId: string }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [machine, setMachine] = useState("");

  useEffect(() => {
    let alive = true;
    createClient()
      .from("service_reports")
      .select("id, task_id, number, status, visit_date, template, info, engineer_name, engineers, task:task_id!inner(customer_id)")
      .eq("task.customer_id", customerId)
      .order("visit_date", { ascending: false })
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (alive) setRows((data ?? []) as unknown as Row[]);
      });
    return () => {
      alive = false;
    };
  }, [customerId]);

  const machines = useMemo(
    () => Array.from(new Set((rows ?? []).map(machineOf).filter(Boolean))).sort(),
    [rows]
  );

  if (rows === null) return <SkeletonRows rows={2} />;
  if (rows.length === 0) return <p className="text-sm text-ink-faint">{t("report.noneCustomer")}</p>;

  const waiting = rows.filter((r) => r.status === "awaiting_customer").length;
  const shown = machine ? rows.filter((r) => machineOf(r) === machine) : rows;

  return (
    <div className="flex flex-col gap-2">
      {waiting > 0 && (
        <p
          className="rounded-xl px-3 py-2 text-xs font-semibold"
          style={{ background: "rgb(var(--tone-warn) / 0.16)", color: "rgb(var(--tone-warn-ink))" }}
        >
          {t("report.waitingCount").replace("{n}", String(waiting))}
        </p>
      )}

      {machines.length > 1 && (
        <select className="input h-10 py-1.5" value={machine} onChange={(e) => setMachine(e.target.value)}>
          <option value="">{t("report.allMachines")}</option>
          {machines.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      )}

      <ul className="flex flex-col gap-1.5">
        {shown.map((r) => (
          <li key={r.id} className="flex items-center gap-2 rounded-lg bg-surface-soft px-3 py-2">
            <a
              href={`/print/report/${r.id}?noprint=1`}
              target="_blank"
              rel="noreferrer"
              className="min-w-0 flex-1"
            >
              <span className="block truncate text-sm font-semibold text-ink">
                {r.number ?? t("report.draft")} · {formatDate(r.visit_date)} · {reportTitle(r.template)}
              </span>
              <span className="block truncate text-xs text-ink-muted">
                {[machineOf(r), engineerNames(r)].filter(Boolean).join(" · ") || "—"}
              </span>
            </a>
            <StatusChip status={r.status} />
            <Link
              href={`/tasks?task=${r.task_id}`}
              className="shrink-0 text-xs font-semibold text-brand-600"
            >
              {t("report.openTask")} →
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
