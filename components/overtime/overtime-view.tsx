"use client";

import { useMemo, useState } from "react";
import Modal from "@/components/modal";
import DateInput from "@/components/date-input";
import { Avatar } from "@/components/avatar";
import { profileImageUrl } from "@/lib/storage";
import { useLanguage, useT } from "@/lib/i18n/provider";
import type { StringKey } from "@/lib/i18n/dictionary";
import { toast, toastErr } from "@/lib/toast";
import { formatDate } from "@/lib/dates";
import { hm, spanMinutes, type OvertimeEntry, type OvertimePlace, type OvertimeStatus } from "@/lib/overtime";
import { decideOvertime, deleteOvertime, saveOvertime, type OvertimeInput } from "@/app/(app)/overtime/actions";

type Person = { id: string; name: string; avatar_path: string | null };
type Customer = { id: string; name: string };

const TONE: Record<OvertimeStatus, string> = { pending: "warn", approved: "done", rejected: "stuck" };

const monthKey = (d: string) => d.slice(0, 7); // "2026-12"
const thisMonth = () => new Date().toISOString().slice(0, 7);
function shiftMonth(key: string, by: number) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Extra work hours. Engineers write down their own; the head approves or
// rejects everyone's and sees the month's totals per person.
export default function OvertimeView({
  me,
  isHead,
  initial,
  people,
  customers,
}: {
  me: string;
  isHead: boolean;
  initial: OvertimeEntry[];
  people: Person[];
  customers: Customer[];
}) {
  const t = useT();
  const { lang } = useLanguage();
  const [entries, setEntries] = useState(initial);
  const [month, setMonth] = useState(thisMonth());
  const [person, setPerson] = useState(""); // head filter
  const [editing, setEditing] = useState<OvertimeEntry | "new" | null>(null);
  const [rejecting, setRejecting] = useState<OvertimeEntry | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const personOf = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const customerOf = useMemo(() => new Map(customers.map((c) => [c.id, c.name])), [customers]);

  const monthLabel = new Intl.DateTimeFormat(lang === "tr" ? "tr-TR" : "en-GB", { month: "long", year: "numeric" }).format(
    new Date(`${month}-01T12:00:00`)
  );

  const waiting = isHead ? entries.filter((e) => e.status === "pending") : [];
  const inMonth = entries.filter((e) => monthKey(e.work_date) === month && (!person || e.profile_id === person));
  const mine = inMonth.filter((e) => e.profile_id === me);

  // Head: totals per person for the month.
  const totals = useMemo(() => {
    const m = new Map<string, { approved: number; pending: number }>();
    for (const e of entries) {
      if (monthKey(e.work_date) !== month) continue;
      const row = m.get(e.profile_id) ?? { approved: 0, pending: 0 };
      if (e.status === "approved") row.approved += e.minutes;
      if (e.status === "pending") row.pending += e.minutes;
      m.set(e.profile_id, row);
    }
    return Array.from(m.entries()).sort((a, b) => b[1].approved - a[1].approved);
  }, [entries, month]);

  const sum = (list: OvertimeEntry[], s: OvertimeStatus) =>
    list.filter((e) => e.status === s).reduce((n, e) => n + e.minutes, 0);

  function upsert(e: OvertimeEntry) {
    setEntries((l) =>
      (l.some((x) => x.id === e.id) ? l.map((x) => (x.id === e.id ? e : x)) : [e, ...l]).sort((a, b) =>
        a.work_date === b.work_date ? b.start_time.localeCompare(a.start_time) : b.work_date.localeCompare(a.work_date)
      )
    );
  }

  async function decide(e: OvertimeEntry, status: "approved" | "rejected" | "pending", note = "") {
    if (busy) return;
    setBusy(e.id);
    const res = await decideOvertime(e.id, status, note);
    setBusy(null);
    if ("error" in res && res.error) return toastErr(res.error);
    upsert((res as { entry: OvertimeEntry }).entry);
    setRejecting(null);
  }

  async function remove(e: OvertimeEntry) {
    if (!confirm(t("ot.confirmDelete"))) return;
    const res = await deleteOvertime(e.id);
    if ("error" in res && res.error) return toastErr(res.error);
    setEntries((l) => l.filter((x) => x.id !== e.id));
    setEditing(null);
  }

  const row = (e: OvertimeEntry, opts: { showPerson: boolean; actions: boolean }) => {
    const p = personOf.get(e.profile_id);
    const where = e.place === "office" ? t("ot.office") : customerOf.get(e.customer_id ?? "") || t("ot.site");
    const canEdit = e.profile_id === me && e.status === "pending";
    return (
      <li key={e.id} className="rounded-2xl border border-surface-border bg-surface p-3">
        <div className="flex items-start gap-3">
          {opts.showPerson && p && (
            <Avatar id={p.id} name={p.name} src={profileImageUrl(p.avatar_path)} size={36} />
          )}
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => setEditing(e)}
            className="min-w-0 flex-1 text-left disabled:cursor-default"
          >
            {opts.showPerson && p && <span className="block text-sm font-semibold text-ink">{p.name}</span>}
            <span className="block text-sm text-ink">
              <span className="font-semibold">{formatDate(e.work_date)}</span>
              <span className="text-ink-muted">
                {" "}
                · {e.start_time.slice(0, 5)}–{e.end_time.slice(0, 5)} · {where}
              </span>
            </span>
            {e.note && <span className="mt-0.5 block whitespace-pre-wrap text-xs text-ink-muted">{e.note}</span>}
            {e.status === "rejected" && e.decision_note && (
              <span className="mt-1 block text-xs" style={{ color: "rgb(var(--tone-stuck-ink))" }}>
                {t("ot.rejectedBecause")} {e.decision_note}
              </span>
            )}
          </button>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <span className="text-base font-bold tabular-nums text-ink">{hm(e.minutes)}</span>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{
                background: `rgb(var(--tone-${TONE[e.status]}) / 0.16)`,
                color: `rgb(var(--tone-${TONE[e.status]}-ink))`,
              }}
            >
              {t(`ot.status.${e.status}` as StringKey)}
            </span>
          </div>
        </div>
        {opts.actions && (
          <div className="mt-2.5 flex flex-wrap justify-end gap-2 border-t border-surface-border pt-2.5">
            {e.status !== "pending" ? (
              <button type="button" className="btn-ghost py-2" disabled={busy === e.id} onClick={() => decide(e, "pending")}>
                {t("ot.reopen")}
              </button>
            ) : (
              <>
                <button type="button" className="btn-danger py-2" disabled={busy === e.id} onClick={() => setRejecting(e)}>
                  {t("ot.reject")}
                </button>
                <button type="button" className="btn-primary py-2" disabled={busy === e.id} onClick={() => decide(e, "approved")}>
                  {t("ot.approve")}
                </button>
              </>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">{t("ot.title")}</h1>
          <p className="mt-1 text-sm text-ink-muted">{isHead ? t("ot.subtitleHead") : t("ot.subtitle")}</p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
          + {t("ot.add")}
        </button>
      </div>

      {/* Head: what is waiting for a decision, whatever the month. */}
      {isHead && waiting.length > 0 && (
        <section className="mb-6">
          <p className="mb-2 text-sm font-bold text-ink">
            {t("ot.waiting")} <span className="text-ink-faint">({waiting.length})</span>
          </p>
          <ul className="flex flex-col gap-2">{waiting.map((e) => row(e, { showPerson: true, actions: true }))}</ul>
        </section>
      )}

      {/* Month switcher */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="seg">
          <button type="button" className="seg-btn" aria-label={t("ot.prevMonth")} onClick={() => setMonth((m) => shiftMonth(m, -1))}>
            ‹
          </button>
          <span className="min-w-[130px] px-2 text-center text-sm font-semibold capitalize text-ink">{monthLabel}</span>
          <button
            type="button"
            className="seg-btn"
            aria-label={t("ot.nextMonth")}
            disabled={month >= thisMonth()}
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
          >
            ›
          </button>
        </div>
        {isHead && (
          <select className="input h-10 w-auto py-1.5" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">{t("ot.everyone")}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Totals */}
      {isHead ? (
        totals.length > 0 &&
        !person && (
          <section className="card mb-4 overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-faint">
                  <th className="px-4 py-2.5 font-semibold">{t("ot.person")}</th>
                  <th className="px-4 py-2.5 text-right font-semibold">{t("ot.status.approved")}</th>
                  <th className="px-4 py-2.5 text-right font-semibold">{t("ot.status.pending")}</th>
                </tr>
              </thead>
              <tbody>
                {totals.map(([id, v]) => {
                  const p = personOf.get(id);
                  return (
                    <tr key={id} className="border-t border-surface-border">
                      <td className="px-4 py-2.5">
                        <button type="button" className="flex items-center gap-2 text-ink" onClick={() => setPerson(id)}>
                          {p && <Avatar id={p.id} name={p.name} src={profileImageUrl(p.avatar_path)} size={26} />}
                          {p?.name ?? "?"}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-ink">{hm(v.approved)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-ink-muted">{v.pending ? hm(v.pending) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )
      ) : (
        <div className="mb-4 grid grid-cols-2 gap-3">
          <div className="card p-4">
            <p className="text-xs text-ink-muted">{t("ot.approvedMonth")}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{hm(sum(mine, "approved"))}</p>
          </div>
          <div className="card p-4">
            <p className="text-xs text-ink-muted">{t("ot.waitingMonth")}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{hm(sum(mine, "pending"))}</p>
          </div>
        </div>
      )}

      {inMonth.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-surface-border px-4 py-6 text-center text-sm text-ink-faint">
          {t("ot.none")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {inMonth.map((e) => row(e, { showPerson: isHead, actions: false }))}
        </ul>
      )}

      {editing && (
        <EntryForm
          entry={editing === "new" ? null : editing}
          customers={customers}
          onSaved={(e) => {
            upsert(e);
            setMonth(monthKey(e.work_date));
            setEditing(null);
            toast(t("ot.saved"), "success");
          }}
          onDelete={editing === "new" ? undefined : () => remove(editing)}
          onClose={() => setEditing(null)}
        />
      )}

      {rejecting && (
        <RejectForm
          busy={busy === rejecting.id}
          onConfirm={(note) => decide(rejecting, "rejected", note)}
          onClose={() => setRejecting(null)}
        />
      )}
    </div>
  );
}

function EntryForm({
  entry,
  customers,
  onSaved,
  onDelete,
  onClose,
}: {
  entry: OvertimeEntry | null;
  customers: Customer[];
  onSaved: (e: OvertimeEntry) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const [form, setForm] = useState<OvertimeInput>({
    work_date: entry?.work_date ?? new Date().toISOString().slice(0, 10),
    start_time: entry?.start_time.slice(0, 5) ?? "18:00",
    end_time: entry?.end_time.slice(0, 5) ?? "",
    place: entry?.place ?? "site",
    customer_id: entry?.customer_id ?? null,
    note: entry?.note ?? "",
  });
  const [customerText, setCustomerText] = useState(customers.find((c) => c.id === entry?.customer_id)?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof OvertimeInput>(k: K, v: OvertimeInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const minutes = form.end_time ? spanMinutes(form.start_time, form.end_time) : 0;
  const overnight = !!form.end_time && form.end_time < form.start_time;

  async function save() {
    setBusy(true);
    setError(null);
    const res = await saveOvertime(entry?.id ?? null, form);
    setBusy(false);
    if ("error" in res && res.error) return setError(res.error);
    onSaved((res as { entry: OvertimeEntry }).entry);
  }

  return (
    <Modal
      title={entry ? t("ot.edit") : t("ot.add")}
      onClose={onClose}
      footer={
        <div className="flex items-center gap-2">
          {onDelete && (
            <button type="button" className="btn-danger" onClick={onDelete} disabled={busy}>
              {t("common.delete")}
            </button>
          )}
          <span className="flex-1" />
          <button type="button" className="btn-primary" onClick={save} disabled={busy}>
            {busy ? t("common.saving") : t("ot.save")}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 p-4">
        <div>
          <label className="label">{t("ot.day")}</label>
          <DateInput className="input" value={form.work_date} onChange={(e) => set("work_date", e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">{t("ot.start")}</label>
            <input type="time" className="input" value={form.start_time} onChange={(e) => set("start_time", e.target.value)} />
          </div>
          <div>
            <label className="label">{t("ot.end")}</label>
            <input type="time" className="input" value={form.end_time} onChange={(e) => set("end_time", e.target.value)} />
          </div>
        </div>
        {minutes > 0 && (
          <p className="-mt-2 text-sm text-ink-muted">
            {t("ot.total")}: <span className="font-bold text-ink">{hm(minutes)}</span>
            {overnight && ` · ${t("ot.overnight")}`}
          </p>
        )}

        <div>
          <label className="label">{t("ot.where")}</label>
          <div className="seg">
            {(["site", "office"] as OvertimePlace[]).map((p) => (
              <button
                key={p}
                type="button"
                className={`seg-btn ${form.place === p ? "seg-btn-on" : ""}`}
                onClick={() => set("place", p)}
              >
                {p === "site" ? t("ot.site") : t("ot.office")}
              </button>
            ))}
          </div>
        </div>

        {form.place === "site" && (
          <div>
            <label className="label">{t("ot.customer")}</label>
            <input
              className="input"
              list="ot-customers"
              value={customerText}
              placeholder={t("ot.customerHint")}
              onChange={(e) => {
                setCustomerText(e.target.value);
                set("customer_id", customers.find((c) => c.name === e.target.value)?.id ?? null);
              }}
            />
            <datalist id="ot-customers">
              {customers.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          </div>
        )}

        <div>
          <label className="label">{t("ot.note")} *</label>
          <textarea
            className="input min-h-[84px] py-2.5"
            value={form.note}
            maxLength={2000}
            placeholder={t("ot.noteHint")}
            onChange={(e) => set("note", e.target.value)}
          />
        </div>
        {error && <p className="alert-error">{error}</p>}
      </div>
    </Modal>
  );
}

function RejectForm({
  busy,
  onConfirm,
  onClose,
}: {
  busy: boolean;
  onConfirm: (note: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [note, setNote] = useState("");
  return (
    <Modal
      title={t("ot.reject")}
      onClose={onClose}
      footer={
        <div className="flex justify-end">
          <button type="button" className="btn-danger" disabled={busy || !note.trim()} onClick={() => onConfirm(note)}>
            {t("ot.reject")}
          </button>
        </div>
      }
    >
      <div className="p-4">
        <label className="label">{t("ot.rejectReason")} *</label>
        <textarea className="input min-h-[84px] py-2.5" value={note} autoFocus onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}
