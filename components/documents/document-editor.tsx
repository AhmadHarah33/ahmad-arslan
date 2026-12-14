"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import Placeholder from "@tiptap/extension-placeholder";
import type { JSONContent } from "@tiptap/core";
import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconArrowBackUp,
  IconArrowForwardUp,
  IconBold,
  IconExternalLink,
  IconItalic,
  IconLink,
  IconLinkOff,
  IconList,
  IconListCheck,
  IconListNumbers,
  IconMinus,
  IconPhoto,
  IconStrikethrough,
  IconTable,
  IconTrash,
  IconUnderline,
} from "@tabler/icons-react";
import { useT } from "@/lib/i18n/provider";
import { toast, toastErr } from "@/lib/toast";
import { formatDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import { toWebp } from "@/lib/image";
import { signStoragePaths } from "@/lib/report-photos";
import { MAX_DOC_TITLE, type DocumentRow } from "@/lib/documents";
import {
  DOC_IMAGE_BUCKET,
  docExtensions,
  EMPTY_DOC,
  IMAGE_WIDTHS,
  imagePaths,
  isDoc,
  normalizeLink,
  withImageUrls,
} from "@/lib/doc-schema";
import { deleteDocument, saveDocument, type DocumentInput } from "@/app/(app)/documents/actions";

type Status = { kind: "saved"; at: string } | { kind: "saving" } | { kind: "dirty" } | { kind: "offline" };
type Form = { title: string; content: JSONContent; customer_id: string | null; shared: boolean };

const SAVE_AFTER_MS = 900;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const localKey = (id: string) => `mars:doc:${id}`;

// One document, full page, written straight onto the letterhead like a word
// processor. Saves by itself a moment after you stop typing; until the server
// has it, a copy is kept on this device, so a closed tab or lost signal does
// not lose anything.
export default function DocumentEditor({
  doc,
  canEdit,
  author,
  customers,
}: {
  doc: DocumentRow;
  canEdit: boolean;
  author: string;
  customers: { id: string; name: string }[];
}) {
  const t = useT();
  // The starting content (the server's, or a newer unsaved copy from this
  // device) with fresh links for its images. The editor waits for it.
  const [start, setStart] = useState<{ form: Form; restored: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      let form: Form = {
        title: doc.title,
        content: isDoc(doc.content) ? doc.content : EMPTY_DOC,
        customer_id: doc.customer_id,
        shared: doc.shared,
      };
      let restored = false;
      if (canEdit) {
        try {
          const raw = localStorage.getItem(localKey(doc.id));
          if (raw) {
            const local = JSON.parse(raw) as Form & { at: number };
            if (local.at > new Date(doc.updated_at).getTime() && isDoc(local.content)) {
              form = { title: local.title, content: local.content, customer_id: local.customer_id, shared: local.shared };
              restored = true;
            } else localStorage.removeItem(localKey(doc.id));
          }
        } catch {
          /* ignore a broken copy */
        }
      }
      const urls = await signStoragePaths(createClient() as any, DOC_IMAGE_BUCKET, imagePaths(form.content));
      if (alive) setStart({ form: { ...form, content: withImageUrls(form.content, urls) }, restored });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!start) {
    return (
      <div className="mx-auto max-w-4xl">
        <div className="mb-4 h-10 animate-pulse rounded-xl bg-surface-soft" />
        <div className="h-[70vh] animate-pulse rounded-lg bg-surface-soft" />
      </div>
    );
  }
  return <EditorScreen doc={doc} canEdit={canEdit} author={author} customers={customers} start={start} />;
}

function EditorScreen({
  doc,
  canEdit,
  author,
  customers,
  start,
}: {
  doc: DocumentRow;
  canEdit: boolean;
  author: string;
  customers: { id: string; name: string }[];
  start: { form: Form; restored: boolean };
}) {
  const t = useT();
  const router = useRouter();
  const [form, setForm] = useState<Form>(start.form);
  const [status, setStatus] = useState<Status>({ kind: "saved", at: doc.updated_at });
  const [pdfBusy, setPdfBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  // ---- saving: one request at a time; changes made meanwhile follow ----
  const latest = useRef(form);
  const version = useRef(start.restored ? 1 : 0);
  const savedVersion = useRef(0);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(async (): Promise<boolean> => {
    if (!canEdit) return true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (inFlight.current) await inFlight.current;
    if (savedVersion.current === version.current) return true;
    const v = version.current;
    setStatus({ kind: "saving" });
    const run = (async () => {
      try {
        const input: DocumentInput = { ...latest.current, content: JSON.stringify(latest.current.content) };
        const res = await saveDocument(doc.id, input);
        if ("error" in res && res.error) {
          setStatus({ kind: "offline" });
          toastErr(res.error);
          return false;
        }
        savedVersion.current = v;
        if (v === version.current) {
          localStorage.removeItem(localKey(doc.id));
          setStatus({ kind: "saved", at: (res as { updated_at: string }).updated_at });
        }
        return true;
      } catch (e) {
        console.error("Document save failed", e);
        setStatus({ kind: "offline" });
        return false;
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = run;
    const ok = await run;
    if (ok && savedVersion.current !== version.current) return save();
    return ok;
  }, [canEdit, doc.id]);

  const change = useCallback(
    (patch: Partial<Form>) => {
      const next = { ...latest.current, ...patch };
      latest.current = next;
      setForm(next);
      version.current += 1;
      setStatus({ kind: "dirty" });
      if (localTimer.current) clearTimeout(localTimer.current);
      localTimer.current = setTimeout(() => {
        try {
          localStorage.setItem(localKey(doc.id), JSON.stringify({ ...latest.current, at: Date.now() }));
        } catch {
          /* storage full or blocked: the server save still runs */
        }
      }, 250);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
    },
    [doc.id, save]
  );

  // A restored copy still has to reach the server.
  useEffect(() => {
    if (start.restored) {
      toast(t("doc.restored"), "success");
      setStatus({ kind: "dirty" });
      void save();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Signal back: send what is waiting. Leaving: send it now, and warn when
  // the browser is closed before it went through.
  useEffect(() => {
    const online = () => savedVersion.current !== version.current && void save();
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (savedVersion.current !== version.current) {
        void save();
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("online", online);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("beforeunload", beforeUnload);
      if (savedVersion.current !== version.current) void save();
    };
  }, [save]);

  // ---- images: button, paste or drop ----
  const uploadRef = useRef<(files: File[]) => void>(() => {});
  const editor = useEditor({
    extensions: [...docExtensions(), Placeholder.configure({ placeholder: t("doc.bodyPlaceholder") })],
    content: start.form.content,
    editable: canEdit,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: "doc-content", spellcheck: "true" },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        uploadRef.current(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = Array.from((event as DragEvent).dataTransfer?.files ?? []).filter((f) =>
          f.type.startsWith("image/")
        );
        if (!files.length) return false;
        event.preventDefault();
        uploadRef.current(files);
        return true;
      },
    },
    onUpdate: ({ editor }) => change({ content: editor.getJSON() }),
  });

  uploadRef.current = async (files: File[]) => {
    if (!editor || !canEdit) return;
    const supabase = createClient();
    for (const original of files) {
      setUploading((n) => n + 1);
      try {
        const file = await toWebp(original, 1800);
        const ext = file.type === "image/webp" ? "webp" : file.type === "image/png" ? "png" : file.type === "image/jpeg" ? "jpg" : "";
        if (!ext) {
          toastErr(t("doc.imageType"));
          continue;
        }
        if (file.size > MAX_IMAGE_BYTES) {
          toastErr(t("doc.imageTooBig"));
          continue;
        }
        const path = `${doc.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from(DOC_IMAGE_BUCKET).upload(path, file, { contentType: file.type });
        if (error) throw error;
        const urls = await signStoragePaths(supabase as any, DOC_IMAGE_BUCKET, [path]);
        editor
          .chain()
          .focus()
          .insertContent({ type: "image", attrs: { src: urls[path] ?? "", path, width: "100%", alt: "" } })
          .run();
      } catch {
        toastErr(t("doc.imageFailed"));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  // ---- PDF ----
  async function pdf(mode: "download" | "share") {
    if (pdfBusy) return;
    setPdfBusy(true);
    try {
      if (!(await save())) return;
      const res = await fetch(`/api/documents/${doc.id}/pdf`);
      if (!res.ok) {
        const b = await res.json().catch(() => null);
        throw new Error(b?.error || t("doc.pdfFailed"));
      }
      const m = (res.headers.get("Content-Disposition") ?? "").match(/filename\*=UTF-8''([^;]+)/i);
      const name = m ? decodeURIComponent(m[1]) : `${doc.number ?? "belge"}.pdf`;
      const file = new File([await res.blob()], name, { type: "application/pdf" });
      if (mode === "share" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: file.name }).catch(() => undefined);
        return;
      }
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      toastErr(e instanceof Error ? e.message : t("doc.pdfFailed"));
    } finally {
      setPdfBusy(false);
    }
  }
  const canShareFiles = typeof navigator !== "undefined" && typeof navigator.canShare === "function";

  async function remove() {
    if (!confirm(t("doc.confirmDelete"))) return;
    if (timer.current) clearTimeout(timer.current);
    const res = await deleteDocument(doc.id);
    if ("error" in res && res.error) return toastErr(res.error);
    version.current = savedVersion.current; // nothing left to save
    localStorage.removeItem(localKey(doc.id));
    router.push("/documents");
    router.refresh();
  }

  const statusText =
    uploading > 0
      ? t("doc.uploading")
      : status.kind === "saving"
      ? t("doc.saving")
      : status.kind === "dirty"
      ? t("doc.unsaved")
      : status.kind === "offline"
      ? t("doc.offline")
      : `${t("doc.saved")} · ${new Date(status.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;

  return (
    <div className="mx-auto max-w-4xl">
      {/* Top bar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link href="/documents" className="text-sm font-medium text-ink-muted hover:text-ink">
          ← {t("doc.title")}
        </Link>
        <span className="flex-1" />
        {canEdit && (
          <span
            className={`text-xs ${status.kind === "offline" ? "" : "text-ink-faint"}`}
            style={status.kind === "offline" ? { color: "rgb(var(--tone-stuck-ink))" } : undefined}
            aria-live="polite"
          >
            {statusText}
          </span>
        )}
        {canShareFiles && (
          <button type="button" className="btn-ghost h-10 px-3 text-sm md:hidden" onClick={() => pdf("share")} disabled={pdfBusy}>
            {t("doc.share")}
          </button>
        )}
        <button type="button" className="btn-primary h-10 px-4 text-sm" onClick={() => pdf("download")} disabled={pdfBusy}>
          {pdfBusy ? t("doc.preparing") : "PDF"}
        </button>
      </div>

      {canEdit ? (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-muted">
          <select
            className="input h-9 w-auto max-w-[260px] py-1 text-xs"
            value={form.customer_id ?? ""}
            onChange={(e) => change({ customer_id: e.target.value || null })}
            aria-label={t("doc.customer")}
          >
            <option value="">{t("doc.noCustomer")}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <label className="flex cursor-pointer items-center gap-2">
            <span aria-hidden className={`relative h-5 w-9 rounded-full transition ${form.shared ? "bg-brand-600" : "bg-surface-border"}`}>
              <span
                className="absolute top-0.5 h-4 w-4 rounded-full bg-surface shadow transition-all"
                style={{ left: form.shared ? 18 : 2 }}
              />
            </span>
            <input
              type="checkbox"
              className="sr-only"
              checked={form.shared}
              onChange={(e) => change({ shared: e.target.checked })}
            />
            {form.shared ? t("doc.sharedOn") : t("doc.sharedOff")}
          </label>
        </div>
      ) : (
        <p className="mb-3 text-xs text-ink-muted">
          {[author && `${t("doc.by")} ${author}`, formatDate(doc.updated_at.slice(0, 10)), t("doc.readOnly")]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}

      {canEdit && editor && (
        <Toolbar editor={editor} onImage={() => fileInput.current?.click()} />
      )}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) uploadRef.current(files);
        }}
      />

      {/* The page */}
      <div className="doc-paper rounded-lg border border-surface-border p-5 shadow-sm md:px-12 md:py-10">
        <div className="mb-5 flex items-start justify-between gap-4 border-b-2 border-[#323490] pb-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/mars-med-dent-logo.webp" alt="" className="h-9 w-auto" />
          <span className="text-right font-mono text-xs font-semibold text-[#323490]">{doc.number}</span>
        </div>
        {canEdit ? (
          <input
            className="mb-3 w-full bg-transparent text-[26px] font-bold leading-tight text-[#1f2430] outline-none placeholder:text-gray-300"
            placeholder={t("doc.titlePlaceholder")}
            value={form.title}
            maxLength={MAX_DOC_TITLE}
            onChange={(e) => change({ title: e.target.value })}
          />
        ) : (
          form.title && <h1 className="mb-3 text-[26px] font-bold leading-tight text-[#1f2430]">{form.title}</h1>
        )}
        <EditorContent editor={editor} />
      </div>

      {canEdit && (
        <button
          type="button"
          className="mt-6 text-sm font-medium"
          style={{ color: "rgb(var(--tone-stuck-ink))" }}
          onClick={remove}
        >
          {t("doc.delete")}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toolbar: always the same row of buttons (scrolls sideways on a phone), plus
// a second row that appears in a table, on an image or on a link.
// ---------------------------------------------------------------------------
function Toolbar({ editor, onImage }: { editor: Editor; onImage: () => void }) {
  const t = useT();
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");

  const style = editor.isActive("heading", { level: 1 })
    ? "h1"
    : editor.isActive("heading", { level: 2 })
    ? "h2"
    : editor.isActive("heading", { level: 3 })
    ? "h3"
    : "p";

  function setStyle(v: string) {
    const c = editor.chain().focus();
    if (v === "p") c.setParagraph().run();
    else c.setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 }).run();
  }

  function openLink() {
    setLinkValue(editor.getAttributes("link").href ?? "");
    setLinkOpen(true);
  }
  function applyLink() {
    const href = normalizeLink(linkValue);
    if (!href) {
      toastErr(t("doc.badLink"));
      return;
    }
    const { empty } = editor.state.selection;
    if (empty && !editor.isActive("link")) {
      editor
        .chain()
        .focus()
        .insertContent([
          { type: "text", text: linkValue.trim(), marks: [{ type: "link", attrs: { href } }] },
          { type: "text", text: " " },
        ])
        .unsetMark("link")
        .run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
    setLinkOpen(false);
  }

  const inTable = editor.isActive("table");
  const onImageNode = editor.isActive("image");
  const onLink = editor.isActive("link");

  return (
    <div className="sticky top-2 z-20 mb-3 rounded-lg border border-surface-border bg-surface shadow-sm">
      <div className="flex flex-wrap items-center gap-0.5 px-1.5 py-1.5" data-no-swipe>
        <Btn label={t("doc.tUndo")} onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()}>
          <IconArrowBackUp size={18} />
        </Btn>
        <Btn label={t("doc.tRedo")} onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()}>
          <IconArrowForwardUp size={18} />
        </Btn>
        <Sep />
        <select
          className="h-9 shrink-0 rounded-lg bg-transparent px-2 text-[13px] font-medium text-ink hover:bg-surface-soft"
          value={style}
          onChange={(e) => setStyle(e.target.value)}
          aria-label={t("doc.tStyle")}
        >
          <option value="p">{t("doc.style.p")}</option>
          <option value="h1">{t("doc.style.h1")}</option>
          <option value="h2">{t("doc.style.h2")}</option>
          <option value="h3">{t("doc.style.h3")}</option>
        </select>
        <Sep />
        <Btn label={t("doc.tBold")} on={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
          <IconBold size={18} />
        </Btn>
        <Btn label={t("doc.tItalic")} on={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
          <IconItalic size={18} />
        </Btn>
        <Btn label={t("doc.tUnderline")} on={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}>
          <IconUnderline size={18} />
        </Btn>
        <Btn label={t("doc.tStrike")} on={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}>
          <IconStrikethrough size={18} />
        </Btn>
        <Btn label={t("doc.tLink")} on={onLink || linkOpen} onClick={openLink}>
          <IconLink size={18} />
        </Btn>
        <Sep />
        <Btn label={t("doc.tList")} on={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
          <IconList size={18} />
        </Btn>
        <Btn label={t("doc.tNumbered")} on={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
          <IconListNumbers size={18} />
        </Btn>
        <Btn label={t("doc.tChecklist")} on={editor.isActive("taskList")} onClick={() => editor.chain().focus().toggleTaskList().run()}>
          <IconListCheck size={18} />
        </Btn>
        <Sep />
        <Btn label={t("doc.tAlignLeft")} on={editor.isActive({ textAlign: "left" })} onClick={() => editor.chain().focus().setTextAlign("left").run()}>
          <IconAlignLeft size={18} />
        </Btn>
        <Btn label={t("doc.tAlignCenter")} on={editor.isActive({ textAlign: "center" })} onClick={() => editor.chain().focus().setTextAlign("center").run()}>
          <IconAlignCenter size={18} />
        </Btn>
        <Btn label={t("doc.tAlignRight")} on={editor.isActive({ textAlign: "right" })} onClick={() => editor.chain().focus().setTextAlign("right").run()}>
          <IconAlignRight size={18} />
        </Btn>
        <Sep />
        <Btn label={t("doc.tImage")} onClick={onImage}>
          <IconPhoto size={18} />
        </Btn>
        <Btn
          label={t("doc.tTable")}
          on={inTable}
          onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
        >
          <IconTable size={18} />
        </Btn>
        <Btn label={t("doc.tDivider")} onClick={() => editor.chain().focus().setHorizontalRule().run()}>
          <IconMinus size={18} />
        </Btn>
      </div>

      {linkOpen && (
        <form
          className="flex items-center gap-2 border-t border-surface-border px-2 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
        >
          <input
            autoFocus
            className="input h-9 min-w-0 flex-1 py-1 text-sm"
            placeholder={t("doc.linkPlaceholder")}
            value={linkValue}
            inputMode="url"
            onChange={(e) => setLinkValue(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setLinkOpen(false)}
          />
          <button type="submit" className="btn-primary h-9 px-3 text-sm">
            {t("doc.apply")}
          </button>
          <button type="button" className="h-9 px-2 text-sm text-ink-muted" onClick={() => setLinkOpen(false)}>
            {t("common.cancel")}
          </button>
        </form>
      )}

      {!linkOpen && onLink && (
        <ContextRow>
          <span className="min-w-0 max-w-[50vw] truncate text-xs text-ink-muted">{editor.getAttributes("link").href}</span>
          <Chip
            onClick={() => window.open(editor.getAttributes("link").href, "_blank", "noopener,noreferrer")}
            icon={<IconExternalLink size={15} />}
          >
            {t("doc.openLink")}
          </Chip>
          <Chip onClick={openLink} icon={<IconLink size={15} />}>
            {t("doc.editLink")}
          </Chip>
          <Chip onClick={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()} icon={<IconLinkOff size={15} />}>
            {t("doc.removeLink")}
          </Chip>
        </ContextRow>
      )}

      {onImageNode && (
        <ContextRow>
          <span className="text-xs text-ink-muted">{t("doc.imageSize")}</span>
          {IMAGE_WIDTHS.map((w) => (
            <Chip
              key={w}
              on={editor.getAttributes("image").width === w}
              onClick={() => editor.chain().focus().updateAttributes("image", { width: w }).run()}
            >
              {w}
            </Chip>
          ))}
          <Chip danger onClick={() => editor.chain().focus().deleteSelection().run()} icon={<IconTrash size={15} />}>
            {t("doc.delImage")}
          </Chip>
        </ContextRow>
      )}

      {inTable && (
        <ContextRow>
          <Chip onClick={() => editor.chain().focus().addRowAfter().run()}>+ {t("doc.row")}</Chip>
          <Chip onClick={() => editor.chain().focus().addColumnAfter().run()}>+ {t("doc.column")}</Chip>
          <Chip onClick={() => editor.chain().focus().deleteRow().run()}>− {t("doc.row")}</Chip>
          <Chip onClick={() => editor.chain().focus().deleteColumn().run()}>− {t("doc.column")}</Chip>
          <Chip danger onClick={() => editor.chain().focus().deleteTable().run()} icon={<IconTrash size={15} />}>
            {t("doc.delTable")}
          </Chip>
        </ContextRow>
      )}
    </div>
  );
}

// Buttons keep the text cursor where it is (no focus steal), so the phone
// keyboard stays open and the formatting lands on the selection.
function Btn({
  label,
  on,
  disabled,
  onClick,
  children,
}: {
  label: string;
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition active:scale-95 disabled:opacity-30 ${
        on ? "bg-surface-soft text-ink" : "text-ink-muted hover:bg-surface-soft hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function Sep() {
  return <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-surface-border" />;
}

function ContextRow({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto border-t border-surface-border px-2 py-1.5" data-no-swipe>
      {children}
    </div>
  );
}

function Chip({
  on,
  danger,
  icon,
  onClick,
  children,
}: {
  on?: boolean;
  danger?: boolean;
  icon?: React.ReactNode;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`flex h-8 shrink-0 items-center gap-1 rounded-md border px-2.5 text-xs font-semibold transition ${
        on ? "border-brand-600 bg-brand-600/10 text-brand-600" : "border-surface-border text-ink hover:border-ink-faint"
      }`}
      style={danger ? { color: "rgb(var(--tone-stuck-ink))" } : undefined}
    >
      {icon}
      {children}
    </button>
  );
}

