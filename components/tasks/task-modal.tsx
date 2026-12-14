"use client";

import { IconPencil } from "@tabler/icons-react";
import { useMemo, useRef, useState } from "react";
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
import DescriptionField from "./description-field";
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

  // Phone only: the machine / parts / cost half of the form folds away.
  const [more, setMore] = useState(false);
  const modelLabel = models.find((m) => m.id === modelId)?.name ?? "";
  const brandLabel = companies.find((c) => c.id === companyId)?.name ?? "";
  const machineLine =
    [brandLabel, modelLabel].filter(Boolean).join(" ") || t("task.machineOptional");

  const sectionCard = "rounded-[20px] bg-surface p-3.5 md:rounded-none md:bg-transparent md:p-0";

  // One look for every amount: currency symbol picker + number in a single box,
  // same height as the footer buttons.
  const moneyField = (
    label: string,
    value: string,
    onText: (v: string) => void,
    currency: TaskCurrency,
    onCurrency: (c: TaskCurrency) => void
  ) => (
    <div className="flex h-12 overflow-hidden rounded-[14px] border-[1.5px] border-surface-border bg-surface focus-within:border-brand-500">
      <select
        aria-label={`${label} — currency`}
        className="w-12 shrink-0 cursor-pointer appearance-none border-r-[1.5px] border-surface-border bg-surface-soft text-center text-sm font-semibold text-ink-muted outline-none"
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
        className="min-w-0 flex-1 bg-transparent px-3 text-[15px] font-medium text-ink outline-none placeholder:text-ink-faint"
        value={value}
        disabled={!editable}
        placeholder="0"
        onChange={(e) => onText(sanitizeAmount(e.target.value))}
      />
    </div>
  );

  const partsInput = moneyField(
    t("task.partsCost"),
    partsCostShown,
    setPartsCostText,
    partsCurrency,
    setPartsCurrency
  );
  const serviceInput = moneyField(
    t("task.serviceCharge"),
    serviceCharge,
    setServiceCharge,
    serviceCurrency,
    setServiceCurrency
  );

  // Desktop costs strip: parts + service = total, kept in the sticky footer.
  const costStrip = (
    <div className="hidden flex-wrap items-end gap-3 md:flex">
      <div className="flex w-44 flex-col gap-1">
        <label className="text-[11px] text-ink-muted">{t("task.partsCost")}</label>
        {partsInput}
      </div>
      <span className="pb-3 text-lg text-ink-faint">+</span>
      <div className="flex w-44 flex-col gap-1">
        <label className="text-[11px] text-ink-muted">{t("task.serviceCharge")}</label>
        {serviceInput}
      </div>
      <span className="pb-3 text-lg text-ink-faint">=</span>
      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-ink-muted">{t("task.total")}</span>
        <div className="flex h-12 min-w-[110px] items-center rounded-md bg-surface-soft px-4 text-lg font-bold text-ink">
          {totalText || "—"}
        </div>
      </div>
    </div>
  );

  const footer = editable ? (
    <div className="flex flex-wrap items-end justify-between gap-3">
      {costStrip}
      {!isNew ? (
        <button
          className="h-12 rounded-[14px] border-[1.5px] px-4 text-sm font-semibold transition hover:bg-surface-soft disabled:opacity-50"
          style={{
            borderColor: "rgb(var(--tone-stuck) / var(--tone-ring))",
            color: "rgb(var(--tone-stuck-ink))",
          }}
          onClick={remove}
          disabled={saving}
        >
          {t("common.delete")}
        </button>
      ) : (
        <span className="md:hidden" />
      )}
      <div className="ml-auto flex gap-2">
        <button
          className="btn-ghost h-11"
          onClick={onClose}
          disabled={saving}
        >
          {createdTask ? t("task.done") : t("common.cancel")}
        </button>
        <button
          className="btn-primary h-11 px-5"
          onClick={save}
          disabled={saving}
        >
          {saving ? t("common.saving") : isNew ? t("task.create") : t("common.save")}
        </button>
      </div>
    </div>
  ) : (
    <p className="text-center text-xs text-ink-faint">
      {t("task.onlyOwn")}
    </p>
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

  return (
    <Modal
      title={isNew ? t("task.new") : editable ? t("task.edit") : t("task.one")}
      onClose={onClose}
      footer={footer}
      xl
    >
      <div className="flex flex-col gap-4 bg-[rgb(var(--canvas))] p-4 md:flex-row md:gap-0 md:bg-transparent md:p-0">
        {/* ---- Main column ---- */}
        <div className="contents md:flex md:min-w-0 md:flex-[2_1_0] md:flex-col md:gap-5 md:px-6 md:py-5">
          <div className="order-2">
            <label className="label" htmlFor="task-title">
              {t("task.title")} <span className="text-[rgb(var(--tone-stuck-ink))]">*</span>
            </label>
            <input
              id="task-title"
              className="input !h-[54px] !rounded-[14px] !px-4 !text-[17px] font-medium"
              value={title}
              disabled={!editable}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("task.titlePlaceholder")}
            />
          </div>

          <div className="order-3">
            <DescriptionField
              value={description}
              onChange={setDescription}
              disabled={!editable}
            />
          </div>

          <div className={`order-4 ${sectionCard}`}>
            <label className="label">{t("task.assignees")}</label>
            <AssigneeSection
              isNew={isNew}
              taskId={current?.id}
              profile={profile}
              engineers={engineers}
              assignees={assignees}
              setAssignees={setAssignees}
            />
          </div>

          {!isNew && (
            <div className={`order-[5] ${sectionCard}`}>
              <TaskReports taskId={current!.id} editable={editable} />
            </div>
          )}

          {(createdTask ||
            (!isNew && current!.status === "pending_approval") ||
            (status === "done" &&
              partsCount > 0 &&
              (!current || current.status !== "pending_approval"))) && (
            <div className="order-5 flex flex-col gap-2 md:order-none">
              {createdTask && (
                <p
                  className="rounded-xl px-3 py-2 text-sm"
                  style={{ background: "rgb(var(--tone-done) / 0.14)", color: "rgb(var(--tone-done-ink))" }}
                >
                  {t("task.created")}
                </p>
              )}
              {!isNew && current!.status === "pending_approval" && (
                <p className="rounded-xl border border-dashed border-surface-border px-3 py-2.5 text-xs text-ink-muted">
                  {t("task.pendingApprovalBanner")}
                </p>
              )}
              {status === "done" && partsCount > 0 && (!current || current.status !== "pending_approval") && (
                <p
                  className="rounded-xl px-3 py-2.5 text-xs"
                  style={{ background: "rgb(var(--tone-warn) / 0.16)", color: "rgb(var(--tone-warn-ink))" }}
                >
                  {t("task.markDoneNotice")}
                </p>
              )}
            </div>
          )}

          {/* Phone: teal toggle for the machine / parts / cost half */}
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((v) => !v)}
            className="order-[8] flex min-h-[56px] items-center gap-2.5 rounded-[20px] bg-[rgb(var(--tone-done-ink))] px-3.5 py-2.5 text-left text-white md:hidden"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[12.5px] font-semibold">{t("task.machineParts")}</span>
              <span className="truncate text-[11px] text-white/75">
                {machineLine}
                {partsCount > 0 ? ` · ${partsCount}` : ""}
              </span>
            </span>
            {partsTotal > 0 && (
              <span className="text-[13px] font-semibold">
                {CURRENCY_SYMBOLS[partsCurrency]}
                {formatAmount(partsTotal)}
              </span>
            )}
            <ChevronDown className={`h-4 w-4 transition-transform ${more ? "rotate-180" : ""}`} />
          </button>

          {/* Parts used + custom properties */}
          <div
            className={`order-[10] flex-col gap-4 rounded-[20px] bg-surface p-3.5 md:flex md:rounded-[18px] md:bg-surface-soft md:p-4 ${
              more ? "flex" : "hidden"
            }`}
          >
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-bold text-ink">{t("task.partsUsed")}</p>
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
              </div>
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
            </div>

            {!isNew && (
              <div className="border-t border-surface-border pt-4">
                <p className="label">{t("customers.properties")}</p>
                <CustomFields
                  entity="task"
                  recordId={current!.id}
                  canManage={canEditData(profile)}
                  canEditValues={editable}
                  hideNames={["Yer", "Makina", "Müdahale*", "Intervention*"]}
                />
              </div>
            )}

            {/* Phone only: the cost fields live in the footer on desktop */}
            <div className="grid grid-cols-2 gap-3 border-t border-surface-border pt-4 md:hidden">
              <div>
                <label className="label">{t("task.partsCost")}</label>
                {partsInput}
              </div>
              <div>
                <label className="label">{t("task.serviceCharge")}</label>
                {serviceInput}
              </div>
            </div>
          </div>
        </div>

        {/* ---- Side column ---- */}
        <div className="contents md:flex md:max-w-[380px] md:flex-[1_1_0] md:flex-col md:gap-4 md:border-l md:border-surface-border md:bg-surface-soft md:px-6 md:py-5">
          <div className={`order-6 ${sectionCard}`}>
            <label className="label">{t("task.status")}</label>
            <div role="radiogroup" aria-label={t("task.status")} className="flex flex-wrap gap-1.5">
              {TASK_STATUSES.filter(
                (s) => s.key !== "pending_approval" || status === "pending_approval"
              ).map((s) => {
                const on = status === s.key;
                return (
                  <button
                    key={s.key}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={!editable}
                    onClick={() => setStatus(s.key)}
                    className={`flex h-9 items-center gap-1.5 rounded-full border-[1.5px] bg-surface px-3 text-xs font-semibold text-ink transition disabled:opacity-60 ${
                      on ? "border-ink" : "border-surface-border hover:border-ink-faint"
                    }`}
                  >
                    <span
                      className="h-[7px] w-[7px] rounded-full"
                      style={{ background: `rgb(var(${STATUS_VAR[s.key]}))` }}
                    />
                    {t(statusKey(s.key))}
                  </button>
                );
              })}
            </div>

            <label className="label mt-4">{t("task.priority")}</label>
            <div
              role="radiogroup"
              aria-label={t("task.priority")}
              className="grid grid-cols-3 gap-1 rounded-[13px] bg-surface-soft p-1 md:bg-[rgb(var(--tone-neutral)/0.14)]"
            >
              {TASK_PRIORITIES.map((p) => {
                const on = priority === p;
                return (
                  <button
                    key={p}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={!editable}
                    onClick={() => setPriority(p)}
                    className={`flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] text-[13px] font-semibold transition disabled:opacity-60 ${
                      on ? "bg-surface shadow-card" : "text-ink-muted"
                    }`}
                    style={on ? { color: `rgb(var(${PRIORITY_VAR[p]}-ink))` } : undefined}
                  >
                    {t(priorityKey(p))}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`order-7 ${sectionCard}`}>
            <label className="label" htmlFor="task-due">
              {t("task.dueDate")}
            </label>
            <DateInput
              id="task-due"
              className="input"
              value={dueDate}
              disabled={!editable}
              onChange={(e) => setDueDate(e.target.value)}
            />
            {editable && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[
                  { k: "task.dueToday", d: 0 },
                  { k: "task.dueTomorrow", d: 1 },
                  { k: "task.dueWeek", d: 7 },
                ].map((q) => (
                  <button
                    key={q.k}
                    type="button"
                    onClick={() => setDueDate(isoInDays(q.d))}
                    className="h-8 rounded-full bg-surface px-3 text-xs font-medium text-ink-muted transition hover:text-ink md:bg-surface"
                  >
                    {t(q.k as StringKey)}
                  </button>
                ))}
                {dueDate && (
                  <button
                    type="button"
                    onClick={() => setDueDate("")}
                    className="h-8 px-2 text-xs text-ink-faint underline"
                  >
                    {t("common.clear")}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className={`order-[7] ${sectionCard}`}>
            <label className="label">{t("task.customer")}</label>
            <ComboSelect
              value={customerId}
              options={customers}
              onChange={pickCustomer}
              onCreate={createCustomer}
              emptyLabel={t("task.noCustomer")}
              disabled={!editable}
            />
            {machinePickerOpen && machinesForCustomer.length > 1 && (
              <div className="mt-1.5 rounded-xl border border-dashed border-surface-border p-2">
                <p className="mb-1.5 text-xs text-ink-faint">{t("task.pickMachine")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {machinesForCustomer.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className="chip bg-surface-soft text-ink-muted"
                      onClick={() => applyMachine(m)}
                    >
                      {machineLabel(m, companies, cities, models)}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="text-xs text-ink-faint underline"
                    onClick={() => setMachinePickerOpen(false)}
                  >
                    {t("common.dismiss")}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className={`order-[7] ${sectionCard}`}>
            <InterventionField
              recordId={current?.id}
              disabled={!editable}
              onPick={(fieldId, value) => {
                intervention.current = { fieldId, value };
              }}
            />
          </div>

          {/* City / brand / model come from the shared catalog rather than
              per-field option lists, so adding a model on the Catalog page
              shows up here immediately and the model list follows the brand. */}
          <div
            className={`order-[9] flex-col gap-3 rounded-[20px] bg-surface p-3.5 md:flex md:rounded-none md:bg-transparent md:p-0 ${
              more ? "flex" : "hidden"
            }`}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">{t("task.city")}</label>
                <ComboSelect
                  value={cityId}
                  options={cities}
                  onChange={setCityId}
                  onCreate={createCity}
                  emptyLabel={t("customers.noCity")}
                />
              </div>
              <div>
                <label className="label">{t("customers.brand")}</label>
                <select
                  className="input"
                  value={companyId}
                  onChange={(e) => pickBrand(e.target.value)}
                >
                  <option value="">{t("customers.noBrand")}</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label">{t("task.model")}</label>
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
        </div>
      </div>

      {error && (
        <p className="alert-error mx-4 mb-4 md:mx-6">{error}</p>
      )}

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
