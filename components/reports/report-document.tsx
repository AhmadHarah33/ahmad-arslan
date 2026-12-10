import {
  RESULT_TR,
  isSection,
  personRow,
  sectionTitle,
  reportEngineers,
  reportTitle,
  visibleFields,
  visitSpan,
  type ServiceReport,
  type TemplateField,
  reportCustomer,
} from "@/lib/reports";
import { formatDate } from "@/lib/dates";

// The service report as the customer sees it: on paper, in the PDF and on the
// signing page. Plain markup with fixed colours (no theme tokens), so it prints
// the same in light and dark mode. Turkish, like the other printed documents.

export function stamp(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export default function ReportDocument({
  report,
  companyName,
  companyPhone,
  companyAddress,
  photoUrls = {},
}: {
  report: ServiceReport;
  companyName: string;
  companyPhone?: string;
  companyAddress?: string;
  // Signed links for the report's photos (path -> URL). A photo without one
  // shows as an empty frame (the template preview).
  photoUrls?: Record<string, string>;
}) {
  const info = report.info ?? {};
  const machine = [info.brand, info.model].filter(Boolean).join(" ");
  const checks = (report.checklist ?? []).filter((c) => c?.label);
  const training = report.template?.kind === "training";
  // The checklist in its sections ("## Title" lines start a new one).
  const groups: { title: string; items: typeof checks }[] = [];
  for (const c of checks) {
    if (isSection(c.label)) groups.push({ title: sectionTitle(c.label), items: [] });
    else {
      if (!groups.length) groups.push({ title: "", items: [] });
      groups[groups.length - 1].items.push(c);
    }
  }
  const checkCount = groups.reduce((n, g) => n + g.items.length, 0);

  // The fields in the template's order. Long text gets its own block; short
  // answers (yes/no, numbers, choices) that follow each other share a table.
  const blocks: (
    | { kind: "text"; title: string; text: string }
    | { kind: "short"; rows: [string, string][] }
    | { kind: "photos"; title: string; paths: string[] }
    | { kind: "people"; title: string; rows: { name: string; title: string }[] }
  )[] = [];
  const shortValue = (f: TemplateField): string => {
    if (f.id === "result") return RESULT_TR[report.result] ?? "";
    const v = report.answers?.[f.id];
    if (f.type === "yesno") return v === true ? "Evet" : v === false ? "Hayır" : "";
    if (typeof v !== "string" || !v.trim()) return "";
    return f.type === "number" && f.unit ? `${v} ${f.unit}` : v;
  };
  for (const f of visibleFields(report.template)) {
    if (f.type === "people") {
      const v = report.answers?.[f.id];
      const rows = (Array.isArray(v) ? v : []).map(personRow).filter((r) => r.name);
      if (rows.length) blocks.push({ kind: "people", title: f.label, rows });
      continue;
    }
    if (f.type === "photos") {
      const v = report.answers?.[f.id];
      const paths = Array.isArray(v) ? v : [];
      if (paths.length) blocks.push({ kind: "photos", title: f.label, paths });
      continue;
    }
    const isShort = f.id === "result" || f.type === "yesno" || f.type === "number" || f.type === "choice";
    if (isShort) {
      const v = shortValue(f);
      if (!v) continue;
      const last = blocks[blocks.length - 1];
      if (last?.kind === "short") last.rows.push([f.label, v]);
      else blocks.push({ kind: "short", rows: [[f.label, v]] });
    } else {
      const text = f.type === "builtin" ? String((report as any)[f.id] ?? "") : String(report.answers?.[f.id] ?? "");
      if (text.trim()) blocks.push({ kind: "text", title: f.label, text });
    }
  }

  const banner =
    report.status === "draft"
      ? "TASLAK — henüz imzalanmadı"
      : report.status === "awaiting_customer"
      ? "Müşteri imzası bekleniyor"
      : report.status === "refused"
      ? "Müşteri tarafından imzalanmadı"
      : null;
  const engineers = reportEngineers(report);

  function checklistEl() {
    if (checkCount === 0) return null;
    return (
      <div className="mb-4">
        <h3 className="mb-1 text-sm font-bold uppercase tracking-wide text-gray-500">
          {training ? "Eğitim konuları" : "Kontrol listesi"}
        </h3>
        {groups.map((g, gi) => (
          <div key={gi} className={`[break-inside:avoid] ${gi > 0 ? "mt-2" : ""}`}>
            {g.title && <p className="mb-0.5 text-[13px] font-bold text-[#323490]">{g.title}</p>}
            <ul className="grid grid-cols-1 gap-x-4 gap-y-0.5 text-sm sm:grid-cols-2">
              {g.items.map((c, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-gray-500 text-[11px] leading-none">
                    {c.done ? "✓" : ""}
                  </span>
                  {c.label}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  }

  return (
    // lang="tr" so CSS uppercase writes İ/I correctly ("MÜŞTERİ", not "MÜŞTERI").
    <article lang="tr" className="bg-white text-[#1f2430]">
      <header className="relative mb-5 flex items-start justify-between border-b-2 border-[#323490] pb-4">
        <span
          aria-hidden="true"
          className="absolute -bottom-[2px] left-0 h-[5px] w-14 bg-[#BED631] [print-color-adjust:exact]"
        />
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/mars-med-dent-logo.webp" alt={companyName} className="mb-1.5 h-11 w-auto" />
          {companyPhone && <p className="text-sm">{companyPhone}</p>}
          {companyAddress && <p className="text-sm">{companyAddress}</p>}
        </div>
        <div className="text-right text-sm">
          <p className="text-base font-bold">{reportTitle(report.template)}</p>
          <p className="font-mono font-semibold text-[#323490]">{report.number ?? "—"}</p>
          <p>{formatDate(report.visit_date)}</p>
        </div>
      </header>

      {report.status === "cancelled" && (
        <div className="mb-4 rounded border-2 border-[#b42318] px-3 py-2 text-center text-[#b42318]">
          <p className="text-sm font-bold uppercase tracking-wide">İptal edildi</p>
          <p className="text-xs">
            {stamp(report.cancelled_at)}
            {report.cancel_reason ? ` — ${report.cancel_reason}` : ""}
          </p>
        </div>
      )}

      {banner && (
        <p className="mb-4 rounded border border-dashed border-gray-400 px-3 py-1.5 text-center text-xs font-semibold uppercase tracking-wide text-gray-600">
          {banner}
        </p>
      )}

      <div className="mb-5 grid grid-cols-1 gap-x-8 text-sm sm:grid-cols-2">
        <table className="w-full">
          <tbody>
            <Row label="Müşteri" value={reportCustomer(info)} />
            {info.contact_person && info.contact_person !== info.machine_user && (
              <Row label="Yetkili" value={info.contact_person} />
            )}
            <Row label="Cihaz sorumlusu" value={info.machine_user} />
            <Row label="Şehir" value={info.city} />
          </tbody>
        </table>
        <table className="w-full">
          <tbody>
            <Row label="Cihaz" value={machine} />
            <Row label="Seri no" value={info.serial} />
            <Row label="Ziyaret" value={visitSpan(report, formatDate)} />
          </tbody>
        </table>
      </div>

      {training && checklistEl()}

      {blocks.map((b, i) =>
        b.kind === "people" ? (
          <div key={i} className="mb-4">
            <h3 className="mb-1 text-sm font-bold uppercase tracking-wide text-gray-500">{b.title}</h3>
            <table className="w-full text-sm">
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j} className="border-b border-gray-100">
                    <td className="w-8 py-1 text-gray-500">{j + 1}.</td>
                    <td className="py-1 font-medium">{r.name}</td>
                    <td className="py-1 text-gray-600">{r.title}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : b.kind === "photos" ? (
          <div key={i} className="mb-4">
            <h3 className="mb-1.5 text-sm font-bold uppercase tracking-wide text-gray-500">{b.title}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {b.paths.map((p) =>
                photoUrls[p] ? (
                  <a key={p} href={photoUrls[p]} target="_blank" rel="noreferrer" className="block [break-inside:avoid]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photoUrls[p]}
                      alt={b.title}
                      className="aspect-[4/3] w-full rounded border border-gray-200 object-cover"
                    />
                  </a>
                ) : (
                  <div key={p} className="aspect-[4/3] w-full rounded border border-dashed border-gray-300 bg-gray-50" />
                )
              )}
            </div>
          </div>
        ) : b.kind === "text" ? (
          <Section key={i} title={b.title}>
            {b.text}
          </Section>
        ) : (
          <table key={i} className="mb-4 w-full text-sm">
            <tbody>
              {b.rows.map(([label, value]) => (
                <tr key={label} className="border-b border-gray-100">
                  <td className="w-1/2 py-1.5 pr-3 align-top font-medium text-gray-500">{label}</td>
                  <td className="py-1.5">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}

      {report.parts?.length > 0 && (
        <div className="mb-4">
          <h3 className="mb-1 text-sm font-bold uppercase tracking-wide text-gray-500">Kullanılan parçalar</h3>
          <table className="w-full text-sm">
            <tbody>
              {report.parts.map((p, i) => (
                <tr key={i} className="border-b border-gray-100">
                  <td className="py-1">{p.name}</td>
                  <td className="w-16 py-1 text-right">× {p.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!training && checklistEl()}

      {training && checkCount > 0 && (
        <p className="mt-6 text-sm [break-inside:avoid]">
          Yukarıda işaretlenen konularda eğitim aldığımızı onaylarız.
        </p>
      )}

      <div className="mt-8 grid grid-cols-2 items-start gap-8 text-sm [break-inside:avoid]">
        <div className="flex flex-col gap-6">
          {(engineers.length ? engineers : [{ id: "", name: "" }]).map((e, i) => (
            <SignatureBox
              key={e.id || i}
              label="Servis mühendisi"
              name={e.name}
              image={e.signature ?? null}
              when={e.signed_at ?? null}
            />
          ))}
        </div>
        <SignatureBox
          label="Müşteri"
          name={[report.customer_name, report.customer_title].filter(Boolean).join(" · ")}
          image={report.status === "signed" ? report.customer_signature : null}
          when={report.status === "signed" || report.status === "refused" ? report.customer_signed_at : null}
          note={
            report.status === "signed" && report.customer_sign_method === "link"
              ? "Bağlantı üzerinden elektronik olarak imzalandı"
              : report.status === "refused"
              ? `İmzalanmadı: ${report.customer_comment}`
              : null
          }
        />
      </div>
      {report.status === "signed" && report.customer_comment && (
        <p className="mt-3 text-xs text-gray-600">
          <span className="font-semibold">Müşteri notu:</span> {report.customer_comment}
        </p>
      )}

      <footer className="mt-8 border-t pt-3 text-xs text-gray-500">
        {companyName} · {report.number ?? ""} · Mars Technical
      </footer>
    </article>
  );
}

function Row({ label, value }: { label: string; value?: string }) {
  return (
    <tr className="border-b border-gray-100">
      <td className="w-24 py-1.5 pr-3 align-top font-medium text-gray-500">{label}</td>
      <td className="py-1.5">{value || "—"}</td>
    </tr>
  );
}

function Section({ title, children }: { title: string; children: string }) {
  if (!children?.trim()) return null;
  return (
    <div className="mb-4">
      <h3 className="mb-1 text-sm font-bold uppercase tracking-wide text-gray-500">{title}</h3>
      <p className="whitespace-pre-wrap text-sm">{children}</p>
    </div>
  );
}

function SignatureBox({
  label,
  name,
  image,
  when,
  note,
}: {
  label: string;
  name: string;
  image: string | null;
  when: string | null;
  note?: string | null;
}) {
  return (
    <div>
      <div className="mb-1 flex h-20 items-end border-b border-gray-400">
        {image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt={`${label} imzası`} className="max-h-20 w-auto" />
        )}
      </div>
      <p className="text-xs text-gray-500">{label} imzası</p>
      {name && <p className="font-medium">{name}</p>}
      {when && <p className="text-xs text-gray-500">{stamp(when)}</p>}
      {note && <p className="text-xs text-gray-500">{note}</p>}
    </div>
  );
}
