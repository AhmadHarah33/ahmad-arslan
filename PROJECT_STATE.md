# Mars Technical — Project State / Handoff

> Read this first. It captures what the app is, what's built, how it's wired, and
> what's next — so work can resume cold.

## What this is
An internal work-organizer + database (a focused "Notion clone") for **Mars Med
Dent**'s technical-support team. Installable **PWA** (Add to Home Screen) for
iOS/Android, normal web on PC. Three domains: **Customers**, **Spare parts
inventory**, **Tasks** (Kanban + list). Runs on **self-hosted Supabase (Docker)**,
meant to be exposed to a domain via a tunnel (Cloudflare/ngrok).

- **Repo:** `AhmadHarah33/ahmad-arslan`
- **Working branch:** `claude/task-screen-animation-rewrite-kqhwct` (all work is here).
  `claude/notion-clone-mars-med-dent-8vj71l` is the older branch Vercel builds from.
- **LIVE (production):** `https://www.marsmeddenterp.site` — the real deployment.
  Next.js production build on the office PC, self-hosted Supabase in Docker
  alongside it, exposed through a Cloudflare Tunnel. **Real database, real
  accounts** (see "Live deployment" below). This is what the team uses.
- **Vercel demo:** retired. The project built from the old branch in preview mode;
  preview mode was removed on 2026-09-02, so the Vercel project can be deleted.

## Tech stack
Next.js 14 (App Router, TS) · Tailwind (CSS-variable design tokens) · Supabase
(Postgres + Auth + Storage + RLS) · @dnd-kit (kanban) · `@ducanh2912/next-pwa` ·
`qrcode`. No other UI/animation libs — charts and motion are hand-rolled inline
SVG + CSS.

## Live deployment (production)
Runs on the office Windows PC, reached from anywhere at
`https://www.marsmeddenterp.site`.
- **App:** Next.js **production** build (`npm run build` + `npm start`) on port
  3000. Dev mode was far slower (per-route JIT compile) — do not run `next dev`
  as the live server.
- **Database:** self-hosted Supabase stack in Docker (Postgres 15, GoTrue, Kong,
  PostgREST, Storage, Realtime, Studio). Migrations in `supabase/migrations/`.
- **Ingress:** Cloudflare Tunnel (dashboard-managed, token-based). Its compose
  file lives in `cloudflared/` **and is gitignored — it contains the tunnel auth
  token. Never commit it.**
- **Uptime:** Windows Task Scheduler job `MarsApp-Watchdog` runs every 2 min via
  `wscript.exe` + a VBS launcher (so no console window flashes). It starts Next
  only if port 3000 isn't already listening. Scripts in
  `C:\Users\MARS TST\mars-ops\`.
- **Reboots:** Docker Desktop is a *user-session* app, so the stack only comes
  back after someone logs in. For unattended reboots, enable Windows auto-login.
- **Accounts:** 6 real users — Abdulmuin (head), Merve (organizer), Amr, Ahmed,
  Ali Kaan, Ömer (engineers). Self-registration is disabled; the head creates
  accounts from `/admin`.

## Demo / preview mode — removed
The app used to carry a `NEXT_PUBLIC_PREVIEW=1` mode (login skipped, sample data
from `lib/preview.ts`, every server action a no-op) so the UI could be demoed on
Vercel with no backend. Removed 2026-09-02: 51 branches across 30 of 67 files
meant every feature had to be written twice, and production now runs on a real
database. `vercel.json` and the Vercel demo are gone with it.

If a no-backend demo is ever wanted again, `git log -- lib/preview.ts` has the
old implementation — but prefer a seeded throwaway database over branching the
application code a second time. See `CODE_REVIEW.md` §8.

## Architecture / key files
- `app/(app)/` — authenticated area (shared shell). Pages: `page.tsx` (dashboard),
  `tasks/`, `customers/`, `spare-parts/`, `admin/`. Route group so all share
  `app/(app)/layout.tsx` (ThemeProvider + AppShell).
- `app/login/` — login screen; `app/print/task/[id]/` — printable service report.
- `components/app-shell.tsx` — sidebar (desktop) + bottom tab bar (mobile) + top
  bar; mounts CommandPalette, Toaster, SettingsModal; ambient glass background.
- `lib/supabase/{client,server,admin}.ts` — Supabase clients (admin = service role,
  server-only). `middleware.ts` — session refresh + route guard.
- `lib/permissions.ts` (`isHead`, `isManager`, `canEditData`, `canEditTask`,
  `roleLabel`), `lib/auth.ts` (`getProfile`/`requireProfile` — `getProfile` is
  wrapped in React `cache()`; do not unwrap it, see `CODE_REVIEW.md` §6).
- `lib/use-action.ts` — `useAction()`; the standard way to call a server action
  from a component (pending flag, error toast, double-submit guard).
- Custom fields engine: `lib/customFields.ts`, `components/fields/*`,
  `app/(app)/fields/actions.ts`, `lib/fields.server.ts`.
- Tasks: `lib/tasks.server.ts` (`TASK_SELECT`, `normalizeTasks` — flattens the
  `task_assignees` join into `task.assignees[]`), `components/tasks/*`.
- Charts/motion: `components/charts.tsx` (StatTile, ProgressRow, Donut,
  MonthBars), `components/count-up.tsx`, `components/skeleton.tsx`.
- `components/ui.tsx` — `PageHeader` (use it for page titles; three views used to
  hand-roll it), `STATUS_TONE`, status pills.
- Toasts: `lib/toast.ts` (`toast`, `toastErr`) + `components/toaster.tsx`. **Never
  use `alert()`** — use `toastErr`.

## Data model (Postgres, all under RLS)
`profiles` (role head|organizer|engineer, can_edit, theme_accent, theme_mode) ·
`companies` · `customers` (+ `customer_links`) · `spare_parts` (+ min_quantity,
`spare_part_photos`) · `tasks` (+ completed_at, no more single assignee_id;
`status` enum is now `todo|in_progress|done|stuck`) ·
`task_assignees` (join, multi-assignee) · `field_definitions` + `field_values`
(custom fields, 8 types) · `task_comments` · `audit_log` (+ generic trigger) ·
`task_templates` · `maintenance_schedules` (legacy, empty, superseded by agreements) ·
`agreements` + `agreement_machines` + `agreement_visits` + `agreement_assignees` (+
`generate_due_agreement_visits()` RPC, task-done trigger, `agreement_overview` view; see
"Bakım & Garanti" below) ·
`task_parts` (+ inventory-sync trigger) · `app_settings` (company header/branding).
Storage buckets: `spare-part-photos`, `field-files`, `agreement-contracts` (private, PDF).
Migrations live in `supabase/migrations/` (init → custom_fields → theme_and_assignees
→ enhancement3 → task_completed_at → maintenance_fn → app_background →
task_status_stuck → … → customer_machines → **agreements → machine_warranty_reject →
agreement_extras** (2026-10-06). Manual rollbacks for those three: `supabase/rollbacks/`).
Seed in `supabase/seed.sql` (first HEAD account
`head@marsmeddent.local` / `ChangeMe123!`, starter companies, preset custom
fields, task templates).

## Roles & rules
- **Head of engineers** = admin: edits everything, manages users (`/admin`), grants
  per-person `can_edit`. **Organizer**: full data + task access (spare parts,
  customers, every task) but cannot manage accounts. **Engineers**: add tasks and
  customers and edit what they own; edit shared data only if granted `can_edit`.
  Enforced by RLS (`is_head()`, `can_edit_data()`, `can_manage_tasks()`,
  `can_edit_record()`).
- Tasks: multiple assignees. Head assigns anyone; an engineer can **claim** an
  unassigned task (adds only themselves), then edit it.
- Home visibility (home screen only): head sees ALL open tasks (card dashboard:
  KPIs, status donut, 12-month bars, engineer leaderboard, unassigned + low-stock);
  engineers see only unassigned + their own. `/tasks` board still lists everything.

## Features built (chronological enhancements)
1. **v1** — auth, roles, customers, spare parts, tasks kanban/list, admin, PWA.
2. **Custom properties** ("+ Add a property", 8 field types, whole-DB scope) + preset
   fields (Müdahale şekli, Yer, Makina, TEŞHİS, ÇÖZÜM, Rapor; Brand, Installation
   Date, Warranty, Service History, Warranty End). Customer built-ins relabeled
   City/Model/SN.
3. **Theming** (per-user accent + light/dark, CSS-variable tokens), **multi-assignee
   tasks**, customers **grouped by Brand**, smaller spare-parts cards, home visibility.
4. **Quick wins**: ⌘K global search, customer service history, overdue/due-soon
   badges, assignee avatars, change-password.
5. **Analytics** dashboard (stat tiles, per-engineer completion, low-stock).
6. **Workflow**: task comments, **service report PDF** (`/print/task/[id]`),
   task templates, parts-used consumption, Bakım & Garanti agreements (below).
7. **Oversight**: CSV import/export, audit trail (head), expiring-warranty banner.
8. **QR**: per-machine QR (customer modal + report) + camera scanner in ⌘K.
9. **Head dashboard redesign** (card grid).
10. **Liquid-glass UI**: green wallpaper backdrop (`public/bg/green-1.jpg`, blurred,
    theme scrim), frosted `.glass` cards/nav/modals. **Light/Dark only (no System).**
11. **Mobile pass**: toasts (replaced all `alert()`), 16px inputs (no iOS zoom),
    bottom-sheet modals (grab handle + swipe-to-dismiss + sticky footer via Modal's
    `footer` prop), FAB for primary "+" on phones, mobile kanban = one-column
    segmented switcher, stacked custom-field labels.
12. **Motion**: window open animations (`.animate-overlay/-window/-pop/-toast`),
    count-up KPIs, growing bars/donut, skeleton shimmer, page cross-fade
    (`.page-enter`). All respect `prefers-reduced-motion`.
13. Per request: **buttons have NO press/hover scale motion**; FAB appears instantly.
14. **Noteflow-style card redesign**: whole app restyled to a pill-nav shell (rail +
    top bar with teammate avatar stack), rich task cards with priority chip/subtitle/
    progress derived from status/due strip/avatar+attachment+comment counts,
    `.seg`/`.icon-btn` shared classes.
15. **Self-hosted production docs**: README now has a full "Docker + Cloudflare
    Tunnel" walkthrough. Key fact for next time: the **browser talks to Supabase
    directly** (login/uploads via `lib/supabase/client.ts`), so production needs
    **two public hostnames** through the tunnel (app :3000 + Supabase API :54321),
    not one — a single-hostname tunnel breaks off-device logins.
16. **Mobile board fix**: replaced the one-column segmented switcher with the
    pre-redesign pattern — all Kanban columns render together in a horizontally
    scrolling, snap-to-column row, so drag-and-drop between statuses works on
    phones again (desktop grid unchanged). Shell chrome (`.glass-strong`) made
    frosted (90% opacity + blur) instead of flat opaque white.
17. **Board rebuild (compact cards + Stuck column + tone tokens)** — the current
    card/board design. Cards shrunk to Notion density (title, customer, one
    wrapping meta row: avatars/priority/due/counts) — dropped the progress bar
    since it was 1:1 derived from status and added no info. Added a 4th status,
    **`stuck`** (Postgres enum via `alter type ... add value`, migration
    `20260828070000_task_status_stuck.sql`); `TASK_STATUSES` in `lib/types.ts`
    drives the board columns, task-modal status `<select>`, and the dashboard
    donut, so adding a status only means updating that one array + its
    `STATUS_VAR` color entry. **Status/priority colors now live in `--tone-*`
    CSS vars** (`app/globals.css`: `.tone-neutral/-progress/-done/-stuck/-warn/
    -purple`) with separate light/dark values — replaced every hard-coded
    light-only Tailwind chip color (`bg-blue-50` etc.) across `components/ui.tsx`,
    `lib/customFields.ts` tag colors, `lib/dates.ts` due badges, and
    `.btn-danger`, since those were unreadable in dark mode before. Fixed a
    **pre-existing hydration bug**: `DndContext` (dnd-kit) had no explicit `id`,
    so its a11y ids were generated from a render counter that differed
    server vs. client — React discarded and re-rendered the whole board on
    every load. Fixed with `<DndContext id="task-board" ...>`.
18. **Task board/modal animation rewrite** — the board's drag-and-drop had no
    real motion: it used raw `useDraggable`/`useDroppable` from
    `@dnd-kit/core` only, so cards teleported into their new slot instead of
    sliding, even though `@dnd-kit/sortable` + `@dnd-kit/utilities` were
    already in `package.json` and unused anywhere. Rewrote
    `components/tasks/board.tsx`'s drag flow around a flat `tasks` array:
    `onDragOver` live-reorders it across and within columns, `useSortable` +
    `CSS.Transform` give each card FLIP-style motion, `closestCorners`
    collision detection + `MeasuringStrategy.Always` make cross-column drops
    reliable, and a custom `dropAnimation` matches the app's
    `cubic-bezier(0.32, 0.72, 0, 1)` easing. `moveTask` now gets a real
    fractional `position` (midpoint of neighbors) instead of always
    `Date.now()`, so in-column reordering persists correctly. Also: every
    kanban card had been using `.card` (full glass, 20px `backdrop-filter`
    blur) — recomputing blur on every dragged/reflowed card was the actual
    frame-rate killer. New flat `.task-card` class (solid surface + border +
    shadow-only hover, `app/globals.css`) replaces it for board cards only;
    list view/other `.card` usages untouched. Also gave the shared
    `components/modal.tsx` (task modal, all other modals) a real close
    animation — a `closing` state plays `.animate-*-out` keyframes before
    unmounting instead of just vanishing — respecting
    `prefers-reduced-motion` throughout.
19. **Task board mobile UX pass** — drag-and-drop was rough on touch (fights
    native scroll, fiddly with a thumb), so it's now desktop-only:
    `components/tasks/board.tsx` gained a `useIsDesktop()` hook
    (`matchMedia("(min-width: 768px)")`, defaults to `false` so SSR and the
    first client render agree) and cards pass `draggable={isDesktop &&
    canEditTask(...)}` into `useSortable` — on mobile that means no
    listeners are attached at all, and `touch-none` is only applied when
    actually draggable so the column keeps scrolling normally under a
    finger. In its place, each card gets a "⋯" button (`md:hidden`,
    top-right of `CardBody`) opening a bottom `MobileActionSheet` with
    "Edit task" (opens `TaskModal`, same as tapping the card) and "Move
    to…" (lists the other columns; picking one calls the same `moveTask`
    server action the desktop drag uses, appended to the end of the target
    column via `onQuickMove`). Also removed the floating `Fab` "+" button
    from the tasks page — each column already has its own small "+" in its
    header, so the FAB was a redundant, oversized control on small screens.
    Moved the task modal's "Activity" section (comments) up to right after
    the Customer field, before Properties/Parts used — it used to sit at
    the very bottom of the form, past a potentially long custom-fields
    list, making it easy to miss. No permissions code changed for the
    "head" role's edit access — `canEditTask`/`canEditData` in
    `lib/permissions.ts` already return `true` for `role === "head"`
    everywhere (tasks, customers, spare parts), including custom-field
    rename/delete (e.g. renaming the `TEŞHİS` field) via each page's
    `CustomFields canManage={...}` prop, which was already wired to that
    check.

## Conventions
- Every GitHub/commit ends with the Co-Authored-By + Claude-Session footer.
- Build check before every push: `NEXT_TELEMETRY_DISABLED=1 npx next build`.
- Server actions return `{ ok: true, ... }` or `{ error: "…" }` — they do not throw.
- Call them from components through `useAction()` (`lib/use-action.ts`), which
  handles the pending flag, the error toast, and the double-submit guard.
- Errors → `toastErr(msg)`, never `alert`.
- Theme colors come from CSS vars (`--brand-*`, `--surface-*`, `--ink-*`); dark mode
  only via `:root[data-mode="dark"]` (system-following removed).

## What's NOT done / next ideas (backlog)
- **Go live on real Supabase** (biggest next step — currently preview only). See
  README's "Running in production on your own PC (Docker + Cloudflare Tunnel)"
  section for the exact steps if self-hosting; remember the two-hostname tunnel
  requirement above.
- **Turkish (TR/EN) language toggle** — team works in Turkish.
- **Machines as first-class records** (a customer owns several machines, each with SN
  / warranty / QR / history) — currently one `machine` text field.
- Notifications (assigned / due today / low stock), calendar view of the task board itself (the agreements calendar exists).
- Report upgrades: logo upload (app_settings.logo_url exists, no UI yet), customer
  signature, report status (draft→sent), email/share.
- Kanban filters/swimlanes, checklists/subtasks, in-app camera capture.
- Soft-delete/trash + restore, per-module edit grants, offline queue.
- Polish backlog: staggered list reveals, view-transitions API, tighter type scale,
  empty-state illustrations, condense task modal into tabs.

## Verify locally / go live
See `README.md` (Supabase start, env, tunnel, CSV formats, print flow, maintenance
generator, `scripts/backup.sh`).

## Bakım & Garanti (maintenance agreements + warranty) — added 2026-10
Plan and decisions: `PLAN_MAINTENANCE_WARRANTY.md`. Sidebar item "Service" (`/agreements`).
- **Agreement** = one customer, one or more of their machines. Plans: `periodic` (N visits
  a year), `annual` (ONE visit; another the same year = a new agreement), `warranty`
  (extension only, no visits). Statuses: draft / active / ended / cancelled; Expiring,
  Overdue and Unpaid are derived in the `agreement_overview` view, never stored.
- **Visits** are rows in `agreement_visits`; `generate_due_agreement_visits()` turns each
  one into a normal task `remind_days` (3/7/14) before it is due. It runs on dashboard,
  Tasks and Service page loads (no cron). Task → done marks the visit done (after the
  approval step) and can end the agreement; reopening reverses it.
- **Warranty**: `customer_machines.warranty_end` (factory) + the agreement's extension
  (`coverage`, `warranty_months`, `warranty_end`). Effective end = the later of the two.
  The expiring-warranty banner on Customers reads this (the old "Warranty End" custom
  field was empty and is no longer used).
- **Payments** are status-only (amount, currency, due date, paid/unpaid). "Send reminder"
  creates an internal board task; nothing is sent to the customer.
- **Pages**: `/agreements` (stat cards, calendar, urgent/payment panel),
  `/agreements/customers` (table + CSV export), `/agreements/new`, `/agreements/[id]/edit`.
  A live agreement's plan and visit count are fixed (cancel and open a new one); drafts
  can change anything. Signed contract PDFs upload from the form.
- **Code**: `lib/agreements.ts` (dates), `lib/agreements.dashboard.ts` (pure stat/calendar
  maths), `lib/agreements.server.ts` (loaders), `app/(app)/agreements/`,
  `components/agreements/`.
- Old per-customer maintenance schedules were removed from the UI; the table and
  `generate_due_maintenance()` remain in the DB, unused.

## Automatic warranty, payment receipts, second head — added 2026-10-21
Migration `20261021000000_warranty_receipts_head.sql` (not auto-applied; see README/RESTORE for the
backup-first routine).
- **Warranty is automatic.** Catalog → each model has `machine_models.warranty_months`. A customer's
  factory warranty ends at *Installation Date* (customer custom field, matched by name in
  `lib/warranty.server.ts`) + the model's months − 1 day. Past it the customer is **Out** until a Service
  agreement with a warranty extension covers their machine (`effectiveWarrantyEnd`; `ended` agreements
  still count, drafts/cancelled don't). Where nothing can be computed (no install date, or the model has no
  months) the old manual In/Out switch and the typed machine warranty date still apply ("manual" state).
  Pure maths: `lib/warranty.ts`; loader: `loadWarrantyData` → Customers page/modal, agreement form,
  Service dashboard, expiring banner, printed agreement. `customers.status` is no longer the source of
  truth where a warranty can be computed.
- **Payment + receipt.** Each saved agreement has Paid/Unpaid in the form's Payment section
  (`components/agreements/payment-receipt.tsx`). Marking it paid requires the accounting receipt (makbuz)
  — `agreements.receipt_path` in the private `agreement-receipts` bucket (PDF/JPG/PNG/WebP, 10 MB);
  enforced by the `agreements_paid_needs_receipt` check (NOT VALID, so old rows are untouched) and by
  `setPaymentStatus`. A paid agreement's receipt can't be replaced/removed until it is marked unpaid.
- **Abdulmuin = head** via the migration (matched by e-mail). Roles are otherwise managed in /admin.

## Service reports (servis raporu) + signature links + notifications — added 2026-12-02
Migration `20261202000000_service_reports.sql` (additive; applied to live on 2026-12-02 after a backup).
- **One report per visit**, inside the task window ("Service reports"). Draft → engineer signs
  (number `SR-YYYY-NNNN` issued by the DB, content frozen) → customer signs on the engineer's phone
  **or** through a private link → locked. "Not accepted" (with reason) is also a final state.
  The lock and numbering live in the `service_report_guard` trigger, so no path can bypass them.
- Report copies customer/machine (`info`) and parts (`parts`) at signing time, so it stays true
  even if the records change later.
- **Signature link**: `/sign/<token>` — public (excluded in `middleware.ts`), no login. Only the
  SHA-256 of the token is stored; valid 7 days; "Send link" makes a new one (old stops working).
  Engineer shares it via a prefilled WhatsApp message (`wa.me`) or copy. Runs server-side with the
  service role (`lib/supabase/admin.ts`, fetch set to no-store).
- **Notifications** (`notifications` table + bell in the shell): written by a trigger when a
  customer answers through the link; sent to the report's engineer, the task's assignees, head(s)
  and organizer. Bell polls every 60 s; clicking opens `/tasks?task=<id>`.
- Printed/PDF report: `/print/report/[id]`, `/api/reports/[id]/pdf`; shared markup in
  `components/reports/report-document.tsx` (Turkish, fixed colours).
- Not done yet: photos on reports, reminders for unsigned links, requiring a signed report before
  a task can be Done, converting old "Rapor" uploads.

### Report templates — added 2026-12-03
- Table `report_templates` (migration `20261203000000_report_templates.sql`, applied to live after backup `backups/mars-20261203-103702.sql`). Kinds: `repair` (Servis Raporu), `installation` (Kurulum Raporu), `agreement` (periodic/yearly maintenance, with checklist). Agreement templates list `model_ids`; empty = general one.
- Only the head edits (RLS `is_head()` + server check). Page `/report-templates` (sidebar link for head only): rename/reorder/hide the standard fields (work_done can't be hidden), add own fields (text, yes/no, number+unit, choice), checklist items, machine models, live preview, duplicate.
- A report keeps a copy of its template (`service_reports.template`, `answers` for custom fields, `template_id` without FK so deleting a template never touches locked reports). Frozen after the engineer signs.
- "+ New report" asks which template; agreement-visit tasks suggest the agreement template made for the task's model.
- Printed result ("Sonuç") is plain text now; checklist only prints when the template has one.
- Fixed 2026-12-14: `scripts/backup.sh` rotation broke on the space in "MARS TST"; the failing `rm` also stopped the script before the off-PC code copy.

### Multi-day visits + reports on the customer page — added 2026-12-03
- `service_reports.left_date` (migration `20261203010000_report_left_date.sql`, applied to live after backup `backups/mars-20261203-115147.sql`): null = left the same day; must be >= visit_date; frozen after the engineer signs (separate trigger `service_reports_left_date_guard`). Printed as "03.12.2026 10:00 → 05.12.2026 16:00 (3 gün)" via `visitSpan()`.
- Customer window has a read-only "Service reports" section (`components/customers/customer-reports.tsx`): all reports for the customer, waiting-for-signature warning, machine filter, links to the report and its task.

### Extra hours, report photos, phone navigation — added 2026-12-04
- `overtime_entries` (migration `20261204000000_overtime_and_report_photos.sql`, applied to live after backup `backups/mars-20261204-213117.sql`). Page `/overtime`. Engineers add their own (pending, editable until decided); only the head approves/rejects (reason required) — enforced by trigger `overtime_guard` + RLS. Minutes computed in the DB (end < start = past midnight). Bell notifications `overtime_new` (to heads) and `overtime_approved/rejected` (to the engineer).
- Report templates have a `photos` field type. Files in private bucket `report-photos` under `<report id>/`; insert only while the report is a draft; no delete policy. Signed links via `lib/report-photos.ts` (rewrites the internal origin to the public one on the server).
- Phone: bottom bar is 5 icons without labels (Home, Tasks, Service, Customers, Parts). `components/mobile-drawer.tsx`: right-side menu opened by swiping left in the middle band of the screen or tapping the avatar (replaces the avatar dropdown). Swipes on horizontal scrollers, inputs, canvas, or while a modal is open are ignored.

## Gaps audit — 2026-12-15
See `docs/APP-GAPS-AUDIT.md`: spare-parts "Order list" / "Past orders" buttons are manager-only (engineers never see them); task_comments and task_templates tables have no UI.

## Parts sales + order warranty — added 2026-12-15
Details in `docs/PLAN_PARTS_WARRANTY_AND_SALES.md`. Tables `buyers`, `part_sales`, `part_sale_items`
(+ `order_list_items.warranty_quantity`), RPC `save_part_sale`, numbers SL-YYYY-NNNN. Migration applied to live.

## How to deploy to live (done by hand 2026-12-15)
1. `bash scripts/backup.sh` (database, files, off-PC copy). Do this first, always.
2. Stop any `next dev` (it shares `.next` with the build). Create
   `C:\Users\MARS TST\mars-ops\maintenance.lock` so the watchdog stays out.
3. Stop the live node process on port 3000, then `npm run build`
   (with `PLAYWRIGHT_BROWSERS_PATH=C:\TaskApp\.playwright`).
4. Delete the lock and start `node node_modules\next\dist\bin\next start` hidden,
   output to `mars-ops\server.log` / `server-err.log` (or just wait: the watchdog
   starts it within 2 minutes). Check `/login` returns 200 locally and on the domain.
5. New migrations are applied to the live DB with
   `docker exec -i supabase_db_mars-technical-support psql -U postgres -v ON_ERROR_STOP=1 -1 < <file>`
   then `notify pgrst, 'reload schema'`. Rollbacks live in `supabase/rollbacks/`.
Downtime is about one to two minutes. The branch deployed on 2026-12-15 was
`claude/dashboards-sidebar-profile-settings` (not yet merged into the older Vercel branch).
