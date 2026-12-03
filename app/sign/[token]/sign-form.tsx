"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SignaturePad, { type SignaturePadHandle } from "@/components/reports/signature-pad";
import { submitSignature } from "./actions";

export default function SignForm({
  token,
  status,
  defaultName,
  defaultTitle,
}: {
  token: string;
  status: string;
  defaultName: string;
  defaultTitle: string;
}) {
  const router = useRouter();
  const pad = useRef<SignaturePadHandle>(null);
  const [mode, setMode] = useState<"accept" | "refuse">("accept");
  const [name, setName] = useState(defaultName);
  const [title, setTitle] = useState(defaultTitle);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status !== "awaiting_customer") {
    return (
      <button
        onClick={() => window.print()}
        className="h-12 w-full rounded-xl bg-[#323490] text-sm font-semibold text-white"
      >
        Yazdır / PDF olarak kaydet
      </button>
    );
  }

  async function submit() {
    setError(null);
    const signature = mode === "accept" ? pad.current?.toDataUrl() ?? null : null;
    if (mode === "accept" && !signature) {
      setError("Lütfen imzanızı çizin.");
      return;
    }
    setBusy(true);
    const res = await submitSignature(token, { accept: mode === "accept", name, title, comment, signature });
    setBusy(false);
    if ("error" in res && res.error) {
      setError(res.error);
      return;
    }
    router.refresh();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const input =
    "h-12 w-full rounded-xl border-[1.5px] border-gray-300 bg-white px-3 text-base outline-none focus:border-[#323490]";

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm">
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 text-sm font-semibold">
        <button
          type="button"
          onClick={() => setMode("accept")}
          className={`h-10 rounded-lg ${mode === "accept" ? "bg-white shadow-sm" : "text-gray-500"}`}
        >
          Onaylıyorum
        </button>
        <button
          type="button"
          onClick={() => setMode("refuse")}
          className={`h-10 rounded-lg ${mode === "refuse" ? "bg-white shadow-sm" : "text-gray-500"}`}
        >
          Onaylamıyorum
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-gray-600">Ad soyad *</span>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-gray-600">Ünvan / görev</span>
          <input
            className={input}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Örn. Laboratuvar sorumlusu"
          />
        </label>
      </div>

      <label className="mt-3 block text-sm">
        <span className="mb-1 block font-medium text-gray-600">
          {mode === "accept" ? "Notunuz (isteğe bağlı)" : "Neden onaylamıyorsunuz? *"}
        </span>
        <textarea
          className="min-h-[80px] w-full rounded-xl border-[1.5px] border-gray-300 bg-white p-3 text-base outline-none focus:border-[#323490]"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>

      {mode === "accept" && (
        <div className="mt-3">
          <span className="mb-1 block text-sm font-medium text-gray-600">İmza *</span>
          <SignaturePad ref={pad} clearLabel="Temizle" hint="Parmağınızla buraya imza atın" />
          <p className="mt-2 text-xs text-gray-500">
            İmzalayarak yukarıdaki raporda yazan servis işleminin yapıldığını onaylamış olursunuz.
          </p>
        </div>
      )}

      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <button
        onClick={submit}
        disabled={busy}
        className="mt-4 h-12 w-full rounded-xl bg-[#323490] text-base font-semibold text-white disabled:opacity-60"
      >
        {busy ? "Gönderiliyor…" : mode === "accept" ? "İmzala ve gönder" : "Yanıtı gönder"}
      </button>
    </section>
  );
}
