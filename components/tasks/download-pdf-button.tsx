"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/provider";
import { toastErr } from "@/lib/toast";

// Fetches the PDF instead of a plain <a download> link, because a plain link
// can't report a failed render (missing Chromium install, a crashed page) —
// it just does nothing and leaves the user guessing.
export default function DownloadPdfButton({
  taskId,
  url,
  label,
}: {
  taskId: string;
  // Another PDF route (a service report); defaults to the task's own report.
  url?: string;
  label?: string;
}) {
  const t = useT();
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");

  async function download() {
    setState("busy");
    try {
      const res = await fetch(url ?? `/api/tasks/${taskId}/pdf`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || "Could not generate the PDF.");
      }
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
      const filename = match ? decodeURIComponent(match[1]) : `task-${taskId}.pdf`;

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // Revoking immediately can cancel the save in some browsers.
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
      setState("idle");
    } catch (e) {
      setState("failed");
      toastErr(e instanceof Error ? e.message : "Could not generate the PDF.");
    }
  }

  return (
    <button
      type="button"
      onClick={download}
      disabled={state === "busy"}
      className="-mr-2 flex min-h-[36px] items-center rounded-md px-2 text-[13px] font-medium text-brand-600 transition hover:bg-surface-soft disabled:opacity-60"
    >
      {state === "busy"
        ? t("task.pdfPreparing")
        : state === "failed"
        ? t("task.pdfFailedRetry")
        : `⭳ ${label ?? t("task.downloadReport")}`}
    </button>
  );
}
