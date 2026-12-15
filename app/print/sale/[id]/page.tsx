import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/dates";
import { formatAmount } from "@/lib/money";

const DEFAULT_COMPANY = { company_name: "Mars Med Dent", company_phone: "", company_address: "" };
const SYMBOL: Record<string, string> = { TRY: "₺", EUR: "€" };

const TEXT = {
  tr: {
    title: "Parça Satış Makbuzu",
    buyer: "Alıcı",
    phone: "Telefon",
    company: "Firma",
    address: "Adres",
    notes: "Not",
    date: "Tarih",
    partNumber: "Parça no",
    name: "Parça adı",
    qty: "Adet",
    price: "Birim fiyat",
    total: "Tutar",
    warranty: "Garanti",
    grand: "Genel toplam",
    accountant: "Muhasebe onayı",
    confirmed: "Onaylandı",
    notConfirmed: "Bekliyor",
    notFound: "Satış bulunamadı.",
  },
  en: {
    title: "Spare Parts Sale Receipt",
    buyer: "Buyer",
    phone: "Phone",
    company: "Company",
    address: "Address",
    notes: "Notes",
    date: "Date",
    partNumber: "Part number",
    name: "Part name",
    qty: "Qty",
    price: "Unit price",
    total: "Amount",
    warranty: "Warranty",
    grand: "Grand total",
    accountant: "Accountant",
    confirmed: "Confirmed",
    notConfirmed: "Waiting",
    notFound: "Sale not found.",
  },
} as const;

type Item = {
  id: string;
  part_number: string;
  name: string;
  quantity: number;
  unit_price: number;
  warranty: boolean;
};

export default async function SalePrint({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { lang?: string };
}) {
  const L = TEXT[searchParams.lang === "en" ? "en" : "tr"];
  const supabase = createClient();

  const [{ data: sale }, { data: settings }, { data: rawItems }] = await Promise.all([
    supabase.from("part_sales").select("*").eq("id", params.id).single(),
    supabase.from("app_settings").select("*").eq("id", 1).single(),
    supabase
      .from("part_sale_items")
      .select("id, part_number, name, quantity, unit_price, warranty")
      .eq("sale_id", params.id)
      .order("position"),
  ]);

  if (!sale) return <main className="p-10 text-center">{L.notFound}</main>;
  const company = (settings as typeof DEFAULT_COMPANY | null) ?? DEFAULT_COMPANY;
  const items = ((rawItems ?? []) as Item[]).map((i) => ({ ...i, unit_price: Number(i.unit_price) }));
  const sym = SYMBOL[sale.currency] ?? sale.currency;
  const amount = (i: Item) => (i.warranty ? 0 : i.quantity * i.unit_price);
  const grand = items.reduce((n, i) => n + amount(i), 0);

  return (
    <main className="bg-white text-black">
      <header className="mb-6 flex items-start justify-between border-b border-black pb-3">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/mars-med-dent-logo.webp" alt={company.company_name} className="mb-1.5 h-11 w-auto" />
          {company.company_phone && <p className="text-sm">{company.company_phone}</p>}
          {company.company_address && <p className="text-sm">{company.company_address}</p>}
        </div>
        <div className="text-right text-sm">
          <p className="text-xl font-bold uppercase tracking-wide">{L.title}</p>
          <p className="font-semibold">{sale.number}</p>
          <p>
            {L.date}: {formatDate(sale.created_at)}
          </p>
        </div>
      </header>

      <table className="mb-5 w-full text-sm">
        <tbody>
          <InfoRow label={L.buyer} value={sale.buyer_name} bold />
          {sale.buyer_phone && <InfoRow label={L.phone} value={sale.buyer_phone} />}
          {sale.buyer_company && <InfoRow label={L.company} value={sale.buyer_company} />}
          {sale.buyer_address && <InfoRow label={L.address} value={sale.buyer_address} />}
          {sale.notes && <InfoRow label={L.notes} value={sale.notes} />}
          <InfoRow
            label={L.accountant}
            value={sale.accountant_confirmed_at ? `${L.confirmed} · ${formatDate(sale.accountant_confirmed_at)}` : L.notConfirmed}
          />
        </tbody>
      </table>

      <table className="w-full table-fixed border-collapse text-[12px] leading-snug">
        <colgroup>
          <col style={{ width: "6%" }} />
          <col style={{ width: "18%" }} />
          <col style={{ width: "34%" }} />
          <col style={{ width: "8%" }} />
          <col style={{ width: "16%" }} />
          <col style={{ width: "18%" }} />
        </colgroup>
        <thead className="table-header-group">
          <tr className="bg-gray-100 text-left text-black [print-color-adjust:exact]">
            {["#", L.partNumber, L.name, L.qty, L.price, L.total].map((h, i) => (
              <th
                key={h}
                className={`border border-gray-500 px-2 py-1.5 text-[11px] font-bold uppercase tracking-wide ${
                  i === 0 || i === 3 ? "text-center" : i >= 4 ? "text-right" : ""
                }`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={it.id} style={{ breakInside: "avoid", pageBreakInside: "avoid" }}>
              <td className="border border-gray-400 px-2 py-1 text-center text-gray-600">{i + 1}</td>
              <td className="break-words border border-gray-400 px-2 py-1 font-semibold">{it.part_number || "—"}</td>
              <td className="whitespace-pre-wrap break-words border border-gray-400 px-2 py-1">{it.name}</td>
              <td className="border border-gray-400 px-2 py-1 text-center font-bold">{it.quantity}</td>
              <td className="border border-gray-400 px-2 py-1 text-right">
                {it.warranty ? L.warranty : `${sym}${formatAmount(it.unit_price)}`}
              </td>
              <td className="border border-gray-400 px-2 py-1 text-right font-semibold">
                {sym}
                {formatAmount(amount(it))}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={5} className="border border-gray-500 px-2 py-1.5 text-right text-[11px] font-bold uppercase">
              {L.grand}
            </td>
            <td className="border border-gray-500 px-2 py-1.5 text-right text-[14px] font-bold">
              {sym}
              {formatAmount(grand)}
            </td>
          </tr>
        </tfoot>
      </table>
    </main>
  );
}

function InfoRow({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <tr className="border-b border-gray-100">
      <td className="w-28 py-1.5 pr-4 align-top font-medium text-gray-500">{label}</td>
      <td className={`whitespace-pre-line py-1.5 ${bold ? "font-semibold" : ""}`}>{value}</td>
    </tr>
  );
}
