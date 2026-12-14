"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n/provider";
import { toast, toastErr } from "@/lib/toast";
import { deleteAgreement } from "@/app/(app)/agreements/actions";
import { useAgreementPdf } from "@/components/agreements/download-pdf";

// Edit / delete for one agreement row. Edit opens the full agreement form;
// delete is permanent (visits, payment info and the contract file go with it).
export default function RowActions({ id, menu, name }: { id: string; menu?: boolean; name?: string }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const pdf = useAgreementPdf(id);

  async function remove() {
    if (busy || !confirm(t("ag.confirmDelete"))) return;
    setBusy(true);
    try {
      const res = await deleteAgreement(id);
      if (res.error) toastErr(res.error);
      else {
        toast(t("ag.deleted"), "success");
        router.refresh();
      }
    } catch (e) {
      toastErr(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  // One ⋯ button with the four actions in a small menu: four icons per row
  // left no room for the customer's name on a phone.
  if (menu) {
    const item = "flex h-10 w-full items-center rounded-md px-2.5 text-left text-sm text-ink transition hover:bg-surface-soft disabled:opacity-50";
    return (
      <span ref={box} className="relative shrink-0">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t("ag.rowActions").replace("{name}", name ?? "")}
          className="icon-btn h-10 w-10"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.7" />
            <circle cx="12" cy="12" r="1.7" />
            <circle cx="19" cy="12" r="1.7" />
          </svg>
        </button>
        {open && (
          <span
            role="menu"
            className="absolute right-0 top-full z-30 mt-1 block w-52 rounded-lg border border-surface-border bg-surface p-1 shadow-lg"
          >
            <a role="menuitem" href={`/print/agreement/${id}`} target="_blank" rel="noreferrer" className={item} onClick={() => setOpen(false)}>
              {t("task.previewReport")}
            </a>
            <button role="menuitem" type="button" className={item} disabled={pdf.busy} onClick={() => { setOpen(false); pdf.download(); }}>
              {t("ag.downloadPdf")}
            </button>
            <Link role="menuitem" href={`/agreements/${id}/edit`} className={item} onClick={() => setOpen(false)}>
              {t("ag.edit")}
            </Link>
            <button
              role="menuitem"
              type="button"
              className={item}
              style={{ color: "rgb(var(--tone-stuck-ink))" }}
              disabled={busy}
              onClick={() => { setOpen(false); void remove(); }}
            >
              {t("ag.delete")}
            </button>
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="flex shrink-0 items-center gap-0.5">
      <a
        href={`/print/agreement/${id}`}
        target="_blank"
        rel="noreferrer"
        aria-label={t("task.previewReport")}
        title={t("task.previewReport")}
        className="icon-btn h-8 w-8"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      </a>
      <button
        type="button"
        onClick={pdf.download}
        disabled={pdf.busy}
        aria-label={t("ag.downloadPdf")}
        title={t("ag.downloadPdf")}
        className="icon-btn h-8 w-8 disabled:opacity-50"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14" />
        </svg>
      </button>
      <Link
        href={`/agreements/${id}/edit`}
        aria-label={t("ag.edit")}
        title={t("ag.edit")}
        className="icon-btn h-8 w-8"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" />
          <path d="m13.5 6.5 4 4" />
        </svg>
      </Link>
      <button
        type="button"
        onClick={remove}
        disabled={busy}
        aria-label={t("ag.delete")}
        title={t("ag.delete")}
        className="icon-btn h-8 w-8 hover:!text-red-600 disabled:opacity-50"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
        </svg>
      </button>
    </span>
  );
}
