// The documents editor's building blocks, shared by the editor (browser) and
// the print page / PDF (server), so both show a document the same way.
//
// Content is stored as the editor's JSON, never as HTML. HTML is only made
// from it with these extensions, so it can contain nothing else: unsafe links
// and outside images are dropped by sanitizeDoc() before anything is saved.

import type { JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import TextAlign from "@tiptap/extension-text-align";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";

export const DOC_IMAGE_BUCKET = "document-images";
export const IMAGE_WIDTHS = ["33%", "50%", "75%", "100%"] as const;

const SAFE_LINK = /^(https?:\/\/|mailto:|tel:)/i;

// An image either lives in our storage (path; the src is a short-lived link
// filled in when shown) or is an https picture from elsewhere.
export const DocImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      path: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-path"),
        renderHTML: (a) => (a.path ? { "data-path": a.path } : {}),
      },
      width: {
        default: "100%",
        parseHTML: (el) => el.getAttribute("data-width") || "100%",
        renderHTML: (a) => ({ "data-width": a.width, style: `width:${a.width}` }),
      },
    };
  },
});

export function docExtensions() {
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
    Underline,
    Link.configure({
      openOnClick: false,
      autolink: true,
      defaultProtocol: "https",
      protocols: ["mailto", "tel"],
      HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
      validate: (href) => SAFE_LINK.test(href),
    }),
    DocImage.configure({ inline: false, allowBase64: false }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    TaskList,
    TaskItem.configure({ nested: true }),
  ];
}

export const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

export function isDoc(x: unknown): x is JSONContent {
  return !!x && typeof x === "object" && (x as JSONContent).type === "doc";
}

// "example.com" -> "https://example.com"; anything unsafe -> null.
export function normalizeLink(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  if (SAFE_LINK.test(v)) return v;
  if (/^[\w.+-]+@[\w-]+\.[\w.]+$/.test(v)) return `mailto:${v}`;
  if (/^\+?[\d\s()-]{6,}$/.test(v)) return `tel:${v.replace(/[^\d+]/g, "")}`;
  if (/^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(v)) return `https://${v}`;
  return null;
}

// Walk every node.
function mapNodes(node: JSONContent, fn: (n: JSONContent) => JSONContent | null): JSONContent | null {
  const out = fn({ ...node });
  if (!out) return null;
  if (Array.isArray(out.content)) {
    out.content = out.content.map((c) => mapNodes(c, fn)).filter((c): c is JSONContent => !!c);
  }
  return out;
}

// Server side, before saving: drop unsafe links, outside non-https images and
// pasted data: pictures; keep image sizes to the known steps; don't store the
// temporary links of our own images.
export function sanitizeDoc(doc: unknown, docId: string): JSONContent {
  if (!isDoc(doc)) return EMPTY_DOC;
  const clean = mapNodes(doc, (n) => {
    if (n.type === "image") {
      const attrs = { ...(n.attrs ?? {}) };
      const path = typeof attrs.path === "string" ? attrs.path : null;
      if (path) {
        if (!path.startsWith(`${docId}/`) || path.includes("..")) return null;
        attrs.src = "";
      } else if (typeof attrs.src !== "string" || !/^https:\/\//i.test(attrs.src)) {
        return null;
      }
      attrs.width = (IMAGE_WIDTHS as readonly string[]).includes(attrs.width) ? attrs.width : "100%";
      attrs.alt = typeof attrs.alt === "string" ? attrs.alt.slice(0, 200) : null;
      attrs.title = null;
      return { ...n, attrs };
    }
    if (n.marks) {
      n.marks = n.marks.filter((m) => m.type !== "link" || SAFE_LINK.test(String(m.attrs?.href ?? "")));
    }
    return n;
  });
  return clean ?? EMPTY_DOC;
}

// Our own images in the document.
export function imagePaths(doc: unknown): string[] {
  const out: string[] = [];
  const walk = (n: JSONContent) => {
    if (n.type === "image" && typeof n.attrs?.path === "string") out.push(n.attrs.path);
    n.content?.forEach(walk);
  };
  if (isDoc(doc)) walk(doc);
  return out;
}

// Put the short-lived links into our images before showing the document.
export function withImageUrls(doc: unknown, urls: Record<string, string>): JSONContent {
  if (!isDoc(doc)) return EMPTY_DOC;
  return (
    mapNodes(doc, (n) =>
      n.type === "image" && typeof n.attrs?.path === "string"
        ? { ...n, attrs: { ...n.attrs, src: urls[n.attrs.path] ?? "" } }
        : n
    ) ?? EMPTY_DOC
  );
}

// The plain text, for search and the list preview.
const BLOCKS = new Set(["paragraph", "heading", "tableRow", "codeBlock", "horizontalRule"]);
export function docPlainText(doc: unknown): string {
  let out = "";
  const walk = (n: JSONContent) => {
    if (n.type === "text") out += n.text ?? "";
    else if (n.type === "hardBreak") out += "\n";
    else if (n.type === "tableCell" || n.type === "tableHeader") {
      const cell = docPlainText({ type: "doc", content: n.content ?? [] }).replace(/\s+/g, " ");
      out += (out === "" || out.endsWith("\n") ? "" : " | ") + cell;
      return;
    }
    n.content?.forEach(walk);
    if (BLOCKS.has(n.type ?? "") && !out.endsWith("\n")) out += "\n";
  };
  if (isDoc(doc)) walk(doc);
  return out
    .split("\n")
    .map((l) => l.replace(/^(\s*\|\s*)+$/, "").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
