"use client";

import {
  IconActivity,
  IconBuilding,
  IconCalendar,
  IconCheck,
  IconFlag,
  IconMapPin,
  IconPackage,
  IconPencil,
  IconPlus,
  IconProgress,
  IconSearch,
  IconTool,
  IconUser,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CURRENCY_SYMBOLS, STATUS_VAR, TASK_CURRENCIES, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/types";
import type { ServiceReport } from "@/lib/reports";
import type {
  City,
  Company,
  CustomerLite,
  CustomerMachine,
  MachineModel,
  Profile,
  Task,
  TaskAssignee,
  TaskCurrency,
  TaskPriority,
  TaskStatus,
} from "@/lib/types";
import { canEditData, canEditTask, isHead } from "@/lib/permissions";
import {
  addAssignee,
  createTask,
  deleteTask,
  moveTask,
  removeAssignee,
  setLeadAssignee,
  updateTask,
} from "@/app/(app)/tasks/actions";
import Modal from "@/components/modal";
import { useT } from "@/lib/i18n/provider";
import type { StringKey } from "@/lib/i18n/dictionary";
import { Avatar } from "@/components/avatar";
import { statusKey, priorityKey } from "@/lib/i18n/task-keys";
import InterventionField from "./intervention-field";
import { upsertFieldValue } from "@/app/(app)/fields/actions";
import CustomFields from "@/components/fields/CustomFields";
import TaskParts, { draftPartsTotal, type DraftPart } from "./task-parts";
import DownloadPdfButton from "./download-pdf-button";
import TaskReports from "@/components/reports/task-reports";
import ComboSelect from "@/components/combo-select";
import { formatAmount, sanitizeAmount } from "@/lib/money";
import { createCity, createModel } from "@/app/(app)/catalog/actions";
import { createCustomer } from "@/app/(app)/customers/actions";
import { toastErr } from "@/lib/toast";
import { formatDate } from "@/lib/dates";
import DateInput from "@/components/date-input";

type CustomerMachineLite = Pick<
  CustomerMachine,
  "id" | "customer_id" | "city_id" | "company_id" | "model_id" | "serial_number"
>;

export default function TaskModal({
  profile,
  engineers,
  customers,
  companies,
  cities,
  models,
  customerMachines,
  task,
  initialStatus = "todo",
  onClose,
  onSaved,
  onCreated,
  onUpdated,
  onDeleted,
  openReport,
}: {
  profile: Profile;
  engineers: Profile[];
  customers: CustomerLite[];
  companies: Company[];
  cities: City[];
  models: MachineModel[];
  customerMachines: CustomerMachineLite[];
  task: Task | null;
  // Column a new task starts in (set when created from a column's menu).
  initialStatus?: TaskStatus;
  onClose: () => void;
  onSaved: (t: Task) => void;
  // Called after a *create* instead of onSaved, so the board picks the new
  // task up while this modal stays open.
  onCreated?: (t: Task) => void;
  // A status change made from the job view (the dialog stays open).
  onUpdated?: (t: Task) => void;
  onDeleted: (id: string) => void;
  // From a Home shortcut: "new" starts a report, an id opens that report.
  openReport?: string;
}) {
  const t = useT();
  // A brand new task has no id, so custom-field values have nothing to
  // attach to yet. Rather than hide Properties behind a second trip through
  // the board, creating a task keeps this modal open and swaps it into edit
  // mode for the row we just made. Parts and assignees, unlike custom
  // fields, are collected locally below and saved together with the task.
  const [createdTask, setCreatedTask] = useState<Task | null>(null);
  const current = task ?? createdTask;
  const isNew = !current;
  const editable = isNew || canEditTask(profile, current!);
  // An existing task opens as a read-first job card; the form is one tap
  // ("Edit") away, so nobody changes a job by accident.
  const [viewing, setViewing] = useState(!isNew);
  const [viewTask, setViewTask] = useState<Task | null>(task);

  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? initialStatus);
  const [priority, setPriority] = useState<TaskPriority>(
    task?.priority ?? "medium"
  );
  // Assignees. New tasks collect them locally (saved with createTask);
  // existing tasks manage membership live via add/remove/lead actions.
  const [assignees, setAssignees] = useState<TaskAssignee[]>(
    task?.assignees ?? (isNew && !isHead(profile) ? [selfLite(profile)] : [])
  );
  const [customerId, setCustomerId] = useState<string>(task?.customer_id ?? "");
  const [dueDate, setDueDate] = useState<string>(task?.due_date ?? "");
  const [cityId, setCityId] = useState<string>(task?.city_id ?? "");
  const [companyId, setCompanyId] = useState<string>(task?.company_id ?? "");
  const [modelId, setModelId] = useState<string>(task?.model_id ?? "");
  const [serviceCharge, setServiceCharge] = useState<string>(
    task?.service_charge != null ? String(task.service_charge) : ""
  );
  // Parts cost normally follows the parts list below; typing a number here
  // overrides it (null = follow the list).
  // A saved cost that differs from the parts list is a typed one, so it starts
  // as the override; one that matches the list just follows it.
  const [partsCostText, setPartsCostText] = useState<string | null>(
    task?.parts_cost != null ? String(task.parts_cost) : null
  );
  const prevPartsTotal = useRef<number | null>(null);
  const [partsCurrency, setPartsCurrency] = useState<TaskCurrency>(
    task?.parts_currency ?? "TRY"
  );
  const [serviceCurrency, setServiceCurrency] = useState<TaskCurrency>(
    task?.service_currency ?? "TRY"
  );

  // Parts for a task that doesn't exist yet — attached in bulk once
  // createTask returns an id. An existing task's parts live in task_parts
  // and TaskParts manages them directly; either way the totals come back
  // through onTotalsChange below.
  const [draftParts, setDraftParts] = useState<DraftPart[]>([]);
  const [partsTotals, setPartsTotals] = useState({ count: 0, total: 0 });

  // Models belong to a brand, so the list narrows to the brand on this task.
  const brandModels = models.filter((m) => m.company_id === companyId);
  function pickBrand(id: string) {
    setCompanyId(id);
    if (modelId && !models.some((m) => m.id === modelId && m.company_id === id)) {
      setModelId("");
    }
  }

  // A customer with exactly one machine autofills city/brand/model outright;
  // with several, offer a pick instead of guessing which one this job is for.
  const machinesForCustomer = useMemo(
    () => customerMachines.filter((m) => m.customer_id === customerId),
    [customerMachines, customerId]
  );
  const [machinePickerOpen, setMachinePickerOpen] = useState(false);

  function applyMachine(m: CustomerMachineLite) {
    setCityId(m.city_id ?? "");
    setCompanyId(m.company_id ?? "");
    setModelId(m.model_id ?? "");
    setMachinePickerOpen(false);
  }

  function pickCustomer(id: string) {
    setCustomerId(id);
    const list = customerMachines.filter((m) => m.customer_id === id);
    if (list.length === 1) {
      applyMachine(list[0]);
      setMachinePickerOpen(false);
    } else if (list.length > 1) {
      setMachinePickerOpen(true);
    } else {
      setMachinePickerOpen(false);
    }
  }

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The picked Intervention type, held until a new task has an id to save it to.
  const intervention = useRef<{ fieldId: string; value: string }>({ fieldId: "", value: "" });

  async function save() {
    if (!title.trim()) {
      setError(t("task.titleRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    const partsCost =
      partsCostText !== null
        ? parseAmountText(partsCostText) ?? 0
        : isNew
        ? draftPartsTotal(draftParts)
        : partsTotals.total;
    const base = {
      title,
      description,
      status,
      priority,
      customer_id: customerId || null,
      due_date: dueDate || null,
      city_id: cityId || null,
      company_id: companyId || null,
      model_id: modelId || null,
      parts_cost: partsCost || null,
      service_charge: parseAmountText(serviceCharge),
      parts_currency: partsCurrency,
      service_currency: serviceCurrency,
    };
    const leadId = assignees.find((a) => a.is_lead)?.id ?? null;
    const res = isNew
      ? await createTask({
          ...base,
          assignee_ids: assignees.map((a) => a.id),
          lead_assignee_id: leadId,
          parts: draftParts.map((d) => ({
            spare_part_id: d.spare_part_id,
            quantity: d.quantity,
            unit_price: parseAmountText(d.priceText),
          })),
        })
      : await updateTask(current!.id, base);
    setSaving(false);
    if (res?.error) {
      setError(res.error);
      return;
    }
    if (!res?.task) return;
    const saved = res.task as Task;
    if (isNew && intervention.current.fieldId && intervention.current.value) {
      const r = await upsertFieldValue(intervention.current.fieldId, saved.id, intervention.current.value);
      if (r?.error) toastErr(r.error);
    }
    if (isNew) {
      // Keep the dialog up so Properties / Activity become available
      // immediately for the task that was just created.
      setCreatedTask(saved);
      onCreated ? onCreated(saved) : onSaved(saved);
      return;
    }
    onSaved(saved);
  }

  async function remove() {
    if (!current) return;
    if (!confirm(t("task.confirmDelete"))) return;
    setSaving(true);
    const res = await deleteTask(current.id);
    setSaving(false);
    if (res?.error) {
      setError(res.error);
      return;
    }
    onDeleted(current.id);
  }

  const partsCount = isNew ? draftParts.length : partsTotals.count;
  const partsComputed = isNew ? draftPartsTotal(draftParts) : partsTotals.total;
  const partsTotal =
    partsCostText !== null ? parseAmountText(partsCostText) ?? 0 : partsComputed;
  const partsCostShown =
    partsCostText ?? (partsComputed ? String(Math.round(partsComputed * 100) / 100) : "");
  const serviceAmount = parseAmountText(serviceCharge) ?? 0;
  const sameCurrency = partsCurrency === serviceCurrency;
  const totalText =
    partsTotal > 0 || serviceAmount > 0
      ? sameCurrency
        ? `${CURRENCY_SYMBOLS[partsCurrency]}${formatAmount(partsTotal + serviceAmount)}`
        : [
            partsTotal > 0 && `${CURRENCY_SYMBOLS[partsCurrency]}${formatAmount(partsTotal)}`,
            serviceAmount > 0 && `${CURRENCY_SYMBOLS[serviceCurrency]}${formatAmount(serviceAmount)}`,
          ]
            .filter(Boolean)
            .join(" + ")
      : "";

  // Parts/costs and city/brand/model fold away so the form stays short.
  // Desktop shows parts open (there's room); the place details stay folded.
  const [partsOpen, setPartsOpen] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [customerSheet, setCustomerSheet] = useState(false);
  const [peopleSheet, setPeopleSheet] = useState(false);
  // Customers added from the sheet, until the page's list catches up.
  const [addedCustomers, setAddedCustomers] = useState<CustomerLite[]>([]);
  const allCustomers = useMemo(
    () => [...customers, ...addedCustomers.filter((a) => !customers.some((c) => c.id === a.id))],
    [customers, addedCustomers]
  );
  const customer = allCustomers.find((c) => c.id === customerId) ?? null;

  const modelLabel = models.find((m) => m.id === modelId)?.name ?? "";
  const brandLabel = companies.find((c) => c.id === companyId)?.name ?? "";
  const cityLabel = cities.find((c) => c.id === cityId)?.name ?? "";
  const machineName = [brandLabel, modelLabel].filter(Boolean).join(" ");
  const placeLine = [cityLabel, brandLabel, modelLabel].filter(Boolean).join(", ");
  const machineFromCustomer = machinesForCustomer.some(
    (m) => (m.company_id ?? "") === companyId && (m.model_id ?? "") === modelId && !!modelId
  );

  const partsSummary =
    partsCount === 0 && !totalText
      ? t("task.noPartsYet")
      : [partsCount > 0 ? t("task.partsN").replace("{n}", String(partsCount)) : "", totalText]
          .filter(Boolean)
          .join(", ");

  // One look for every amount: currency symbol picker + number in a single box.
  const moneyField = (
    label: string,
    value: string,
    onText: (v: string) => void,
    currency: TaskCurrency,
    onCurrency: (c: TaskCurrency) => void
  ) => (
    <div className="flex h-10 overflow-hidden rounded-md border border-surface-border bg-surface focus-within:border-brand-500">
      <select
        aria-label={`${label} — currency`}
        className="w-11 shrink-0 cursor-pointer appearance-none border-r border-surface-border bg-surface-soft text-center text-sm font-medium text-ink-muted outline-none"
        value={currency}
        disabled={!editable}
        onChange={(e) => onCurrency(e.target.value as TaskCurrency)}
      >
        {TASK_CURRENCIES.map((c) => (
          <option key={c} value={c}>
            {CURRENCY_SYMBOLS[c]}
          </option>
        ))}
      </select>
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        className="min-w-0 flex-1 bg-transparent px-3 text-[15px] text-ink outline-none placeholder:text-ink-faint"
        value={value}
        disabled={!editable}
        placeholder="0"
        onChange={(e) => onText(sanitizeAmount(e.target.value))}
      />
    </div>
  );

  // Who hears about it: everyone assigned except the person creating it.
  const others = assignees
    .filter((a) => a.id !== profile.id)
    .map((a) => a.first_name || a.full_name);

  const footer = editable ? (
    <div className="flex items-center gap-2">
      {!isNew && (
        <button
          className="h-11 rounded-md border px-4 text-sm font-semibold transition hover:bg-surface-soft disabled:opacity-50"
          style={{
            borderColor: "rgb(var(--tone-stuck) / var(--tone-ring))",
            color: "rgb(var(--tone-stuck-ink))",
          }}
          onClick={remove}
          disabled={saving}
        >
          {t("common.delete")}
        </button>
      )}
      {isNew && others.length > 0 && (
        <p className="mr-auto hidden text-[13px] text-ink-faint md:block">
          {t("task.notifyNote").replace("{names}", others.join(", "))}
        </p>
      )}
      <div className="ml-auto flex flex-1 gap-2 md:flex-none">
        <button className="btn-ghost h-11 px-4" onClick={onClose} disabled={saving}>
          {createdTask ? t("task.done") : t("common.cancel")}
        </button>
        <button className="btn-primary h-11 flex-1 px-5 md:flex-none" onClick={save} disabled={saving}>
          {saving ? t("common.saving") : isNew ? t("task.create") : t("common.save")}
        </button>
      </div>
    </div>
  ) : (
    <p className="text-center text-xs text-ink-faint">{t("task.onlyOwn")}</p>
  );

  if (viewing && viewTask) {
    return (
      <TaskView
        task={viewTask}
        profile={profile}
        editable={editable}
        customers={customers}
        companies={companies}
        cities={cities}
        models={models}
        onClose={onClose}
        onEdit={() => setViewing(false)}
        openReport={openReport}
        onChanged={(next) => {
          setViewTask(next);
          setStatus(next.status);
          (onUpdated ?? onSaved)(next);
        }}
      />
    );
  }

  const icon = "h-4 w-4 shrink-0 text-ink-faint";
  // Notion-style property row: grey label on the left, value on the right —
  // the same rows the task page shows once it's saved.
  const row = (ic: React.ReactNode, label: string, value: React.ReactNode) => (
    <div className="flex min-h-[40px] items-start gap-1 py-[7px] text-sm">
      <span className="flex w-[108px] shrink-0 items-center gap-2 pt-[5px] text-ink-muted">
        {ic}
        {label}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 pt-[2px] text-ink">{value}</div>
    </div>
  );
  // A coloured pill with a native select over it: one tap shows the choices.
  const pickPill = (
    label: string,
    text: string,
    tone: string,
    value: string,
    onPick: (v: string) => void,
    options: { value: string; label: string }[]
  ) => (
    <span className="relative inline-flex">
      <span
        className="rounded px-2 py-0.5 text-[13px] font-medium"
        style={{ background: `rgb(var(${tone}) / 0.16)`, color: `rgb(var(${tone}-ink))` }}
      >
        {text}
      </span>
      <select
        aria-label={label}
        value={value}
        disabled={!editable}
        onChange={(e) => onPick(e.target.value)}
        className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-default"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
  );
  const flatChip = (on: boolean) =>
    `inline-flex h-7 items-center rounded px-2 text-[13px] font-medium transition disabled:opacity-60 ${
      on ? "" : "bg-[rgb(var(--tone-neutral)/0.14)] text-ink-muted hover:text-ink"
    }`;
  const onTint = { background: "rgb(var(--tone-progress) / 0.16)", color: "rgb(var(--tone-progress-ink))" };
  const sectionHead = (ic: React.ReactNode, label: string, extra: React.ReactNode, toggle: React.ReactNode) => (
    <div className="flex items-center gap-2">
      {ic}
      <h3 className="text-sm font-semibold text-ink-muted">{label}</h3>
      {extra}
      {toggle}
    </div>
  );
  const toggleBtn = (open: boolean, onClick: () => void, closedText: string, className = "") => (
    <button
      type="button"
      aria-expanded={open}
      onClick={onClick}
      className={`ml-auto inline-flex h-8 items-center gap-1 rounded px-1.5 text-[13px] font-medium text-ink-muted hover:bg-surface-soft hover:text-ink ${className}`}
    >
      {open ? t("task.hide") : closedText}
      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
  );

  return (
    <Modal
      title={isNew ? t("task.new") : editable ? t("task.edit") : t("task.one")}
      onClose={onClose}
      footer={footer}
      lg
    >
      <div className="flex flex-col gap-5 px-5 py-5 md:px-10 md:py-7">
        <div>
          <AutoText
            id="task-title"
            aria-label={t("task.title")}
            value={title}
            disabled={!editable}
            onChange={(v) => {
              setTitle(v.replace(/\n/g, " "));
              if (error) setError(null);
            }}
            onEnter={() => document.getElementById("task-description")?.focus()}
            placeholder={t("task.titleShort")}
            className="text-[26px] font-bold leading-tight tracking-[-0.02em] md:text-[30px]"
          />
          <AutoText
            id="task-description"
            aria-label={t("task.description")}
            value={description}
            disabled={!editable}
            onChange={setDescription}
            placeholder={editable ? t("task.whatsWrong") : ""}
            className="mt-2 text-[15px] leading-relaxed"
          />
          {error && <p className="alert-error mt-3">{error}</p>}
        </div>

        {(createdTask ||
          (!isNew && current!.status === "pending_approval") ||
          (status === "done" && partsCount > 0 && (!current || current.status !== "pending_approval"))) && (
          <div className="flex flex-col gap-2">
            {createdTask && (
              <p
                className="rounded-md px-3 py-2 text-sm"
                style={{ background: "rgb(var(--tone-done) / 0.14)", color: "rgb(var(--tone-done-ink))" }}
              >
                {t("task.created")}
              </p>
            )}
            {!isNew && current!.status === "pending_approval" && (
              <p className="rounded-md border border-dashed border-surface-border px-3 py-2.5 text-xs text-ink-muted">
                {t("task.pendingApprovalBanner")}
              </p>
            )}
            {status === "done" && partsCount > 0 && (!current || current.status !== "pending_approval") && (
              <p
                className="rounded-md px-3 py-2.5 text-xs"
                style={{ background: "rgb(var(--tone-warn) / 0.16)", color: "rgb(var(--tone-warn-ink))" }}
              >
                {t("task.markDoneNotice")}
              </p>
            )}
          </div>
        )}

        <div className="grid border-t border-surface-border pt-1.5 md:grid-cols-2 md:gap-x-8">
          <div>
            {row(
              <IconProgress className={icon} />,
              t("task.status"),
              pickPill(
                t("task.status"),
                t(statusKey(status)),
                STATUS_VAR[status],
                status,
                (v) => setStatus(v as TaskStatus),
                TASK_STATUSES.filter((s) => s.key !== "pending_approval" || status === "pending_approval").map(
                  (s) => ({ value: s.key, label: t(statusKey(s.key)) })
                )
              )
            )}
            {row(
              <IconFlag className={icon} />,
              t("task.priority"),
              pickPill(
                t("task.priority"),
                t(priorityKey(priority)),
                PRIORITY_VAR[priority],
                priority,
                (v) => setPriority(v as TaskPriority),
                TASK_PRIORITIES.map((p) => ({ value: p, label: t(priorityKey(p)) }))
              )
            )}
            {row(
              <IconUser className={icon} />,
              t("task.assignees"),
              <>
                {assignees.map((a) => (
                  <span key={a.id} className="mr-1.5 inline-flex items-center gap-1.5">
                    <Avatar id={a.id} name={a.full_name || a.first_name} size={22} />
                    {a.first_name || a.full_name}
                    {a.is_lead && <span className="text-xs text-amber-500" title={t("task.leadEngineer")}>★</span>}
                  </span>
                ))}
                {assignees.length === 0 && <span className="text-ink-faint">{t("task.unassigned")}</span>}
                {editable && (
                  <button
                    type="button"
                    aria-label={t("task.addPeople")}
                    title={t("task.addPeople")}
                    onClick={() => setPeopleSheet(true)}
                    className="grid h-7 w-7 place-items-center rounded text-ink-faint hover:bg-surface-soft hover:text-ink"
                  >
                    <IconPlus className="h-4 w-4" />
                  </button>
                )}
              </>
            )}
            {row(
              <IconCalendar className={icon} />,
              t("task.dueDate"),
              <>
                {editable &&
                  [
                    { k: "task.dueToday", d: 0 },
                    { k: "task.dueTomorrow", d: 1 },
                    { k: "task.dueWeek", d: 7 },
                  ].map((q) => {
                    const iso = isoInDays(q.d);
                    const on = dueDate === iso;
                    return (
                      <button
                        key={q.k}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setDueDate(on ? "" : iso)}
                        className={flatChip(on)}
                        style={on ? onTint : undefined}
                      >
                        {t(q.k as StringKey)}
                      </button>
                    );
                  })}
                <div className="w-full">
                  <DateInput
                    id="task-due"
                    aria-label={t("task.dueDate")}
                    className="h-7 w-[150px] rounded px-1.5 text-[13px] text-ink-muted hover:bg-surface-soft"
                    value={dueDate}
                    disabled={!editable}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
              </>
            )}
          </div>
          <div>
            {row(
              <IconBuilding className={icon} />,
              t("task.customer"),
              <button
                type="button"
                disabled={!editable}
                onClick={() => setCustomerSheet(true)}
                className="-mx-1.5 flex min-w-0 flex-1 flex-col items-start rounded px-1.5 py-0.5 text-left hover:bg-surface-soft disabled:hover:bg-transparent"
              >
                {customer ? (
                  <>
                    <span className="font-medium">{customer.name}</span>
                    {(customer.location || customer.contact_info) && (
                      <span className="text-[12.5px] text-ink-faint">
                        {[customer.location, customer.contact_info].filter(Boolean).join(". ")}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-ink-faint">{t("task.noCustomer")}</span>
                )}
              </button>
            )}
            {row(
              <IconTool className={icon} />,
              t("taskView.machine"),
              <button
                type="button"
                disabled={!editable}
                onClick={() =>
                  machinesForCustomer.length > 1 ? setCustomerSheet(true) : setPlaceOpen(true)
                }
                className="-mx-1.5 flex min-w-0 flex-1 flex-col items-start rounded px-1.5 py-0.5 text-left hover:bg-surface-soft disabled:hover:bg-transparent"
              >
                {machineName ? <span>{machineName}</span> : <span className="text-ink-faint">{t("task.empty")}</span>}
                {machineFromCustomer && (
                  <span className="text-[12.5px] text-ink-faint">{t("task.fromCustomer")}</span>
                )}
              </button>
            )}
            <InterventionField
              recordId={current?.id}
              disabled={!editable}
              onPick={(fieldId, value) => {
                intervention.current = { fieldId, value };
              }}
              render={(chips) => row(<IconActivity className={icon} />, t("task.visit"), chips)}
            />
          </div>
        </div>

        {/* Parts and costs */}
        <section className="border-t border-surface-border pt-4">
          {sectionHead(
            <IconPackage className={icon} />,
            t("task.partsAndCosts"),
            null,
            toggleBtn(partsOpen, () => setPartsOpen((v) => !v), t("task.show"), "md:hidden")
          )}
          {!partsOpen && <p className="ml-6 mt-0.5 text-[13px] text-ink-faint md:hidden">{partsSummary}</p>}
          <div className={`mt-3 flex-col gap-4 md:flex ${partsOpen ? "flex" : "hidden"}`}>
            {!isNew && (
              <div className="flex items-center gap-3">
                <a
                  href={`/print/task/${current!.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-medium text-ink-muted underline-offset-2 hover:underline"
                >
                  {t("task.previewReport")}
                </a>
                <DownloadPdfButton taskId={current!.id} />
              </div>
            )}
            <TaskParts
              taskId={current?.id}
              editable={editable}
              currencySymbol={CURRENCY_SYMBOLS[partsCurrency]}
              draft={draftParts}
              onDraftChange={setDraftParts}
              onTotalsChange={(totals) => {
                setPartsTotals(totals);
                const prev = prevPartsTotal.current;
                prevPartsTotal.current = totals.total;
                if (prev === null) {
                  // First report is the loaded list: if the saved cost is just
                  // that list's total, keep following it.
                  if (task?.parts_cost != null && Math.abs(totals.total - task.parts_cost) < 0.005) {
                    setPartsCostText(null);
                  }
                } else if (Math.abs(prev - totals.total) > 0.0001) {
                  // Parts were added/removed/repriced: follow the list again.
                  setPartsCostText(null);
                }
              }}
              companies={companies}
              defaultBrandId={companyId}
            />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[13px] text-ink-muted">{t("task.partsCost")}</label>
                {moneyField(t("task.partsCost"), partsCostShown, setPartsCostText, partsCurrency, setPartsCurrency)}
              </div>
              <div>
                <label className="mb-1 block text-[13px] text-ink-muted">{t("task.serviceCharge")}</label>
                {moneyField(t("task.serviceCharge"), serviceCharge, setServiceCharge, serviceCurrency, setServiceCurrency)}
              </div>
              <div className="col-span-2 sm:col-span-1">
                <span className="mb-1 block text-[13px] text-ink-muted">{t("task.total")}</span>
                <div className="flex h-10 items-center rounded-md bg-surface-soft px-3 text-[15px] font-semibold text-ink">
                  {totalText || "—"}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* City, brand and model: filled from the customer's machine, rarely touched */}
        <section className="border-t border-surface-border pt-4">
          {sectionHead(
            <IconMapPin className={icon} />,
            t("task.place"),
            placeLine && !placeOpen ? (
              <span className="hidden min-w-0 truncate text-sm text-ink-faint md:inline">{placeLine}</span>
            ) : null,
            toggleBtn(placeOpen, () => setPlaceOpen((v) => !v), placeLine ? t("task.change") : t("task.show"))
          )}
          {!placeOpen && placeLine && (
            <p className="ml-6 mt-0.5 text-[13px] text-ink-faint md:hidden">{placeLine}</p>
          )}
          {placeOpen && (
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[13px] text-ink-muted">{t("task.city")}</label>
                <ComboSelect
                  value={cityId}
                  options={cities}
                  onChange={setCityId}
                  onCreate={createCity}
                  emptyLabel={t("customers.noCity")}
                />
              </div>
              <div>
                <label className="mb-1 block text-[13px] text-ink-muted">{t("customers.brand")}</label>
                <select className="input" value={companyId} onChange={(e) => pickBrand(e.target.value)}>
                  <option value="">{t("customers.noBrand")}</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[13px] text-ink-muted">{t("task.model")}</label>
                <ComboSelect
                  value={modelId}
                  options={brandModels}
                  onChange={setModelId}
                  onCreate={(name) => createModel(companyId, name)}
                  emptyLabel={t("customers.noModel")}
                  disabled={!companyId}
                  disabledHint={t("customers.pickBrandFirst")}
                />
              </div>
            </div>
          )}
        </section>

        {!isNew && (
          <section className="border-t border-surface-border pt-4">
            <TaskReports taskId={current!.id} editable={editable} />
          </section>
        )}

        {!isNew && (
          <section className="border-t border-surface-border pt-4">
            <h3 className="mb-2 text-sm font-semibold text-ink-muted">{t("customers.properties")}</h3>
            <CustomFields
              entity="task"
              recordId={current!.id}
              canManage={canEditData(profile)}
              canEditValues={editable}
              hideNames={["Yer", "Makina", "Müdahale*", "Intervention*"]}
            />
          </section>
        )}
      </div>

      {customerSheet && (
        <CustomerSheet
          customers={allCustomers}
          value={customerId}
          machines={machinesForCustomer}
          companies={companies}
          cities={cities}
          models={models}
          onPick={(id) => {
            pickCustomer(id);
            // Several machines: stay open so the right one can be picked.
            if (customerMachines.filter((m) => m.customer_id === id).length <= 1) setCustomerSheet(false);
          }}
          onClear={() => {
            setCustomerId("");
            setMachinePickerOpen(false);
            setCustomerSheet(false);
          }}
          onPickMachine={(m) => {
            if (m) applyMachine(m);
            else setMachinePickerOpen(false);
            setCustomerSheet(false);
          }}
          onCreate={async (name) => {
            const res = await createCustomer(name);
            if (res?.id) setAddedCustomers((prev) => [...prev, { id: res.id!, name }]);
            return res;
          }}
          onClose={() => setCustomerSheet(false)}
        />
      )}

      {peopleSheet && (
        <Modal
          title={t("task.assignees")}
          onClose={() => setPeopleSheet(false)}
          footer={
            <div className="flex justify-end">
              <button className="btn-primary h-11 px-6" onClick={() => setPeopleSheet(false)}>
                {t("task.done")}
              </button>
            </div>
          }
        >
          <AssigneeSection
            isNew={isNew}
            taskId={current?.id}
            profile={profile}
            engineers={engineers}
            assignees={assignees}
            setAssignees={setAssignees}
          />
        </Modal>
      )}
    </Modal>
  );
}

// A borderless text box that grows with its text, like a Notion page title.
function AutoText({
  value,
  onChange,
  onEnter,
  className = "",
  ...rest
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value"> & {
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      {...rest}
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (onEnter && e.key === "Enter") {
          e.preventDefault();
          onEnter();
        }
      }}
      className={`block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-ink outline-none placeholder:text-ink-faint focus:ring-0 disabled:opacity-100 ${className}`}
    />
  );
}

const TILE_TONES = ["--tone-progress", "--tone-done", "--tone-purple", "--tone-orange", "--tone-yellow"];
function tileTint(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const v = TILE_TONES[h % TILE_TONES.length];
  return { background: `rgb(var(${v}) / 0.16)`, color: `rgb(var(${v}-ink))` };
}
function initials(name: string) {
  // Only words that start with a letter: "DENTLAB /580DC" is "DE", not "D/".
  const p = name.trim().split(/\s+/).filter((w) => /^\p{L}/u.test(w));
  if (p.length === 0) return name.trim().slice(0, 2).toLocaleUpperCase("tr") || "?";
  return (p.length === 1 ? p[0].slice(0, 2) : p[0][0] + p[1][0]).toLocaleUpperCase("tr");
}

// Choosing the customer: search, the list, "New customer", and — when the
// customer has more than one machine — which machine this job is about.
function CustomerSheet({
  customers,
  value,
  machines,
  companies,
  cities,
  models,
  onPick,
  onClear,
  onPickMachine,
  onCreate,
  onClose,
}: {
  customers: CustomerLite[];
  value: string;
  machines: CustomerMachineLite[];
  companies: Company[];
  cities: City[];
  models: MachineModel[];
  onPick: (id: string) => void;
  onClear: () => void;
  onPickMachine: (m: CustomerMachineLite | null) => void;
  onCreate: (name: string) => Promise<{ id?: string; error?: string } | undefined>;
  onClose: () => void;
}) {
  const t = useT();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const needle = q.trim().toLocaleLowerCase("tr");
  const list = customers
    .filter(
      (c) =>
        !needle ||
        [c.name, c.location, c.contact_info, c.contact_person]
          .filter(Boolean)
          .some((f) => f!.toLocaleLowerCase("tr").includes(needle))
    )
    .slice(0, 80);
  const showMachines = !!value && machines.length > 1;

  async function create() {
    const name = q.trim();
    if (!name) return;
    setBusy(true);
    const res = await onCreate(name);
    setBusy(false);
    if (res?.error) return toastErr(res.error);
    if (res?.id) {
      setAdding(false);
      onPick(res.id);
    }
  }

  return (
    <Modal title={t("task.customer")} onClose={onClose}>
      {/* A steady height, so the sheet doesn't jump while the list filters. */}
      <div className="flex min-h-[60vh] flex-col">
        <label className="flex h-10 items-center gap-2 rounded-md bg-surface-soft px-3 text-ink-faint">
          <IconSearch className="h-4 w-4 shrink-0" />
          <input
            autoFocus={!showMachines}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("task.searchCustomer")}
            aria-label={t("task.searchCustomer")}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-faint"
          />
        </label>

        {showMachines && (
          <div className="mt-4">
            <p className="mb-2 text-[13px] font-semibold text-ink-muted">{t("task.whichMachine")}</p>
            <div className="flex flex-wrap gap-1.5">
              {machines.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onPickMachine(m)}
                  className="inline-flex h-8 items-center rounded bg-[rgb(var(--tone-neutral)/0.14)] px-2.5 text-[13.5px] font-medium text-ink hover:bg-[rgb(var(--tone-progress)/0.16)]"
                >
                  {machineLabel(m, companies, cities, models)}
                </button>
              ))}
              <button
                type="button"
                onClick={() => onPickMachine(null)}
                className="inline-flex h-8 items-center rounded bg-[rgb(var(--tone-neutral)/0.14)] px-2.5 text-[13.5px] font-medium text-ink-muted hover:text-ink"
              >
                {t("task.notAboutMachine")}
              </button>
            </div>
          </div>
        )}

        <ul className="-mx-2 mt-3 flex flex-col">
          {list.map((c) => {
            const on = c.id === value;
            const sub = [c.location, c.contact_info].filter(Boolean).join(". ");
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => onPick(c.id)}
                  className={`flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-surface-soft ${
                    on ? "bg-surface-soft" : ""
                  }`}
                >
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[12.5px] font-semibold"
                    style={tileTint(c.name)}
                  >
                    {initials(c.name)}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[15px] font-medium text-ink">{c.name}</span>
                    {sub && <span className="text-[13px] text-ink-muted">{sub}</span>}
                  </span>
                  {on && <IconCheck className="h-[18px] w-[18px] shrink-0 text-brand-600" />}
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="px-2 py-3 text-sm text-ink-faint">{t("task.noMatch")}</li>}
        </ul>

        <div className="mt-2 border-t border-surface-border pt-2">
          {adding ? (
            <div className="flex gap-2">
              <input
                className="input flex-1"
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t("task.newCustomer")}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    create();
                  }
                }}
              />
              <button className="btn-primary shrink-0 px-4" onClick={create} disabled={busy || !q.trim()}>
                {busy ? t("common.saving") : t("common.add")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex w-full items-center gap-3 rounded-md px-0 py-2 text-[15px] font-medium text-brand-600"
            >
              <span className="grid h-9 w-9 place-items-center rounded-lg border border-dashed border-brand-600/40">
                <IconPlus className="h-[18px] w-[18px]" />
              </span>
              {t("task.newCustomer")}
            </button>
          )}
          {value && (
            <button type="button" onClick={onClear} className="mt-1 py-2 text-[13px] text-ink-faint underline">
              {t("task.removeCustomer")}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

const PRIORITY_VAR: Record<TaskPriority, string> = {
  low: "--tone-done",
  medium: "--tone-warn",
  high: "--tone-stuck",
};

function isoInDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function ChevronDown(p: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" {...p}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function parseAmountText(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function machineLabel(
  m: CustomerMachineLite,
  companies: Company[],
  cities: City[],
  models: MachineModel[]
) {
  const brand = companies.find((c) => c.id === m.company_id)?.name;
  const model = models.find((mm) => mm.id === m.model_id)?.name;
  const city = cities.find((c) => c.id === m.city_id)?.name;
  const parts = [brand, model].filter(Boolean).join(" ");
  return [parts || "—", city].filter(Boolean).join(" · ");
}

function selfLite(p: Profile): TaskAssignee {
  return { id: p.id, full_name: p.full_name, first_name: p.first_name, is_lead: false };
}

// Assignee management. Everyone assigns/unassigns anyone (see canEditTask).
// One assignee can additionally be flagged the lead/responsible engineer,
// shown first and used on the printed report.
function AssigneeSection({
  isNew,
  taskId,
  profile,
  engineers,
  assignees,
  setAssignees,
}: {
  isNew: boolean;
  taskId?: string;
  profile: Profile;
  engineers: Profile[];
  assignees: TaskAssignee[];
  setAssignees: (v: TaskAssignee[]) => void;
}) {
  const t = useT();
  const ids = new Set(assignees.map((a) => a.id));

  async function toggle(p: Profile) {
    const lite = selfLite(p);
    const on = ids.has(p.id);
    const next = on
      ? assignees.filter((a) => a.id !== p.id)
      : [...assignees, lite];
    setAssignees(next);
    if (isNew) return; // saved with createTask
    const res = on
      ? await removeAssignee(taskId!, p.id)
      : await addAssignee(taskId!, p.id);
    if (res?.error) {
      setAssignees(assignees); // revert
      toastErr(res.error);
    }
  }

  async function toggleLead(p: Profile) {
    const makingLead = !assignees.find((a) => a.id === p.id)?.is_lead;
    const next = assignees.map((a) => ({ ...a, is_lead: a.id === p.id ? makingLead : false }));
    setAssignees(next);
    if (isNew) return; // saved with createTask
    const res = await setLeadAssignee(taskId!, p.id, makingLead);
    if (res?.error) {
      setAssignees(assignees); // revert
      toastErr(res.error);
    }
  }

  // Everyone gets the same unconstrained multi-select — any signed-in user
  // assigns or unassigns anyone, including themselves.
  return (
    <div className="flex flex-wrap gap-2">
      {engineers.map((e) => {
        const on = ids.has(e.id);
        const lead = assignees.find((a) => a.id === e.id)?.is_lead;
        const name = e.full_name || e.first_name;
        return (
          <span
            key={e.id}
            className={`inline-flex items-center rounded-full border-[1.5px] transition ${
              on ? "border-brand-600 bg-brand-600/10" : "border-surface-border bg-surface"
            }`}
          >
            <button
              type="button"
              onClick={() => toggle(e)}
              aria-pressed={on}
              className="flex h-[41px] items-center gap-2 pl-1.5 pr-3 text-[13px] font-semibold text-ink"
            >
              <Avatar id={e.id} name={name} size={28} />
              {name}
              {e.id === profile.id && (
                <span className="text-[11px] font-normal text-ink-muted">({t("task.you")})</span>
              )}
            </button>
            {on && (
              <button
                type="button"
                onClick={() => toggleLead(e)}
                title={t("task.leadEngineer")}
                aria-label={t("task.leadEngineer")}
                className={`mr-2 text-sm ${lead ? "text-amber-500" : "text-ink-faint/50 hover:text-ink-faint"}`}
              >
                ★
              </button>
            )}
          </span>
        );
      })}
      {engineers.length === 0 && (
        <span className="text-sm text-ink-faint">{t("task.unassigned")}</span>
      )}
    </div>
  );
}

/* ------------------------------ Job view ------------------------------ */

// What an engineer needs on site, read-first: who, where, how to reach them,
// what's wrong, the reports. Changing the job is behind "Edit".
function TaskView({
  task,
  profile,
  editable,
  customers,
  companies,
  cities,
  models,
  onClose,
  onEdit,
  onChanged,
  openReport,
}: {
  openReport?: string;
  task: Task;
  profile: Profile;
  editable: boolean;
  customers: CustomerLite[];
  companies: Company[];
  cities: City[];
  models: MachineModel[];
  onClose: () => void;
  onEdit: () => void;
  onChanged: (t: Task) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const customer = customers.find((c) => c.id === task.customer_id) ?? null;
  const city = cities.find((c) => c.id === task.city_id)?.name ?? customer?.location ?? "";
  const machine = [
    companies.find((c) => c.id === task.company_id)?.name,
    models.find((m) => m.id === task.model_id)?.name,
  ]
    .filter(Boolean)
    .join(" ");
  const phone = (customer?.contact_info ?? "").trim();
  const dialable = phone.replace(/[^\d+]/g, "");
  const mapsQuery = [customer?.name, city].filter(Boolean).join(", ");

  async function setStatusTo(next: TaskStatus) {
    if (busy) return;
    setBusy(true);
    const r = await moveTask(task.id, next, task.position);
    setBusy(false);
    if ("error" in r && r.error) return toastErr(r.error);
    if (r.task) onChanged(r.task as Task);
  }

  // ---- Finish-job flow -------------------------------------------------------
  // Done on a job with no issued report leads into the report (write it, sign
  // it, customer signs or gets a link) and then offers to close the job. A job
  // whose report is already issued closes straight away.
  const [reports, setReports] = useState<ServiceReport[] | null>(null);
  const [sheet, setSheet] = useState<"ask" | "ready" | null>(openReport === "finish" ? "ask" : null);
  const [finishing, setFinishing] = useState(false);
  const [reportCmd, setReportCmd] = useState<string | undefined>(openReport === "finish" ? undefined : openReport);
  const issued = (list: ServiceReport[] | null) =>
    (list ?? []).filter((r) => r.status === "awaiting_customer" || r.status === "signed" || r.status === "refused");
  const draftReport = (reports ?? []).find((r) => r.status === "draft") ?? null;

  function markDone() {
    if (issued(reports).length > 0) return setStatusTo("done");
    setSheet("ask");
  }
  function startReport() {
    setSheet(null);
    setFinishing(true);
    setReportCmd(`${draftReport ? draftReport.id : "new"}:${Date.now()}`);
  }
  function closeWithoutReport() {
    if (!confirm(t("finish.withoutConfirm"))) return;
    setSheet(null);
    setStatusTo("done");
  }
  const lastIssued = issued(reports).slice(-1)[0] ?? null;

  const primary =
    task.status === "todo"
      ? { label: t("taskView.start"), to: "in_progress" as TaskStatus }
      : task.status === "in_progress" || task.status === "stuck"
        ? { label: t("taskView.markDone"), to: "done" as TaskStatus }
        : null;

  // Notion-style property rows: grey label on the left, value on the right.
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex min-h-[36px] items-center gap-3 py-1">
      <span className="w-[112px] shrink-0 text-sm text-ink-muted">{label}</span>
      <span className="min-w-0 flex-1 text-sm text-ink">{value}</span>
    </div>
  );
  const pill = (label: string, tone: string) => (
    <span
      className="inline-block rounded px-2 py-0.5 text-[13px] font-medium"
      style={{ background: `rgb(var(${tone}) / 0.16)`, color: `rgb(var(${tone}-ink))` }}
    >
      {label}
    </span>
  );
  const heading = "mb-1.5 text-sm font-semibold text-ink-muted";

  return (
    <Modal
      title={t("task.one")}
      onClose={onClose}
      xl
      footer={
        <div className="flex items-center gap-2">
          {editable && (
            <button type="button" className="btn-ghost h-11 px-4" onClick={onEdit}>
              <IconPencil className="h-4 w-4" stroke={1.9} />
              {t("common.edit")}
            </button>
          )}
          <span className="flex-1" />
          {primary && editable && (
            <button
              type="button"
              disabled={busy}
              className="btn-primary h-11 px-5"
              onClick={() => (primary.to === "done" ? markDone() : setStatusTo(primary.to))}
            >
              {busy ? t("common.saving") : primary.label}
            </button>
          )}
        </div>
      }
    >
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-7 px-5 pb-6 pt-6 md:px-10 md:pt-8">
        <div>
          <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em] text-ink md:text-[32px]">
            {task.title || t("task.untitled")}
          </h1>

          {task.status === "pending_approval" && (
            <p className="mt-3 rounded-md bg-surface-soft px-3 py-2.5 text-[13px] text-ink-muted">
              {t("task.pendingApprovalBanner")}
            </p>
          )}

          {/* Properties */}
          <div className="mt-4 border-b border-surface-border pb-2">
            {row(t("task.status"), pill(t(statusKey(task.status)), STATUS_VAR[task.status]))}
            {row(
              t("task.priority"),
              task.priority === "high" ? pill(t(priorityKey(task.priority)), PRIORITY_VAR.high) : t(priorityKey(task.priority))
            )}
            {row(
              t("task.assignees"),
              task.assignees.length ? (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {task.assignees.map((a) => (
                    <span key={a.id} className="flex items-center gap-1.5">
                      <Avatar id={a.id} name={a.full_name || a.first_name} size={22} />
                      {a.id === profile.id ? t("task.you") : a.first_name || a.full_name}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-ink-faint">{t("task.unassigned")}</span>
              )
            )}
            {row(t("task.dueDate"), task.due_date ? formatDate(task.due_date) : <span className="text-ink-faint">{t("task.noDue")}</span>)}
            {row(
              t("task.customer"),
              customer ? customer.name : <span className="text-ink-faint">{t("task.noCustomer")}</span>
            )}
            {customer?.contact_person ? row(t("taskView.contact"), customer.contact_person) : null}
            {phone
              ? row(
                  t("taskView.phone"),
                  dialable.length >= 6 ? (
                    <a href={`tel:${dialable}`} className="font-medium text-brand-600 hover:underline">
                      {phone}
                    </a>
                  ) : (
                    phone
                  )
                )
              : null}
            {city || customer
              ? row(
                  t("task.city"),
                  <span className="flex flex-wrap items-center gap-x-3">
                    <span>{city || "—"}</span>
                    {mapsQuery && (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-brand-600 hover:underline"
                      >
                        {t("taskView.maps")}
                      </a>
                    )}
                  </span>
                )
              : null}
            {machine ? row(t("taskView.machine"), machine) : null}
          </div>
        </div>

        <section>
          <h2 className={heading}>{t("taskView.problem")}</h2>
          {task.description?.trim() ? (
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink">{task.description}</p>
          ) : (
            <p className="text-[15px] text-ink-faint">{t("taskView.noDescription")}</p>
          )}
        </section>

        {/* Reports: writing one is the main job on site */}
        <section>
          <TaskReports
            taskId={task.id}
            editable={editable}
            autoOpen={reportCmd}
            onReports={setReports}
            onEditorClose={(list) => {
              // Back from the report with it issued: offer to close the job.
              if (finishing && issued(list).length > 0 && task.status !== "done") setSheet("ready");
            }}
          />
        </section>

        {/* Parts used (read-only here; change them in Edit) */}
        <section>
          <div className="mb-1.5 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink-muted">{t("task.partsUsed")}</h2>
            <DownloadPdfButton taskId={task.id} />
          </div>
          <TaskParts taskId={task.id} editable={false} currencySymbol={CURRENCY_SYMBOLS[task.parts_currency ?? "TRY"]} />
        </section>

        {!editable && <p className="text-center text-xs text-ink-faint">{t("task.onlyOwn")}</p>}
      </div>

      {sheet === "ask" && (
        <Modal title={t("finish.title")} onClose={() => setSheet(null)}>
          <div className="flex flex-col gap-4 p-1">
            <p className="text-sm text-ink-muted">{t("finish.why")}</p>
            <ol className="flex flex-col gap-2">
              {(["finish.step1", "finish.step2", "finish.step3"] as const).map((k, i) => (
                <li key={k} className="flex items-center gap-3 rounded-md bg-surface-soft px-3 py-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-semibold text-ink-muted">
                    {i + 1}
                  </span>
                  <span className="text-sm font-medium text-ink">{t(k)}</span>
                </li>
              ))}
            </ol>
            <button
              type="button"
              disabled={reports === null}
              onClick={startReport}
              className="btn-primary h-11"
            >
              {draftReport ? t("finish.continueDraft") : t("finish.write")}
            </button>
            <button
              type="button"
              onClick={closeWithoutReport}
              disabled={busy}
              className="min-h-[44px] text-sm font-medium text-ink-muted underline-offset-2 hover:underline"
            >
              {t("finish.withoutReport")}
            </button>
          </div>
        </Modal>
      )}

      {sheet === "ready" && (
        <Modal title={t("finish.readyTitle")} onClose={() => setSheet(null)}>
          <div className="flex flex-col gap-4 p-1">
            <p className="text-sm text-ink">
              {lastIssued?.number ? `${lastIssued.number} · ` : ""}
              {t("finish.readyText")}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSheet(null)}
                className="btn-ghost h-11 flex-1"
              >
                {t("finish.notYet")}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSheet(null);
                  setFinishing(false);
                  setStatusTo("done");
                }}
                className="btn-primary h-11 flex-[1.4]"
              >
                {t("taskView.markDone")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
