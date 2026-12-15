# App gaps audit — what the database has vs. what the app shows

> **Update 2026-12-15 (later the same day):** the user signed in as head and
> confirmed the Order list and Past orders buttons exist and work. They are
> simply manager-only, so an engineer login never shows them. Section 1 below is
> the original finding, kept for the record. The user then asked for warranty
> pieces on orders and a direct-sale feature; both are built and live, see
> `docs/PLAN_PARTS_WARRANTY_AND_SALES.md`. Still open from this audit: sections
> 2 (some role/phone-hidden controls, e.g. "New company" shown to engineers)
> and 3 (`task_comments`, `task_templates` have no UI; cities and machine
> models have no edit screen).

Audited 2026-12-15 on branch `claude/dashboards-sidebar-profile-settings`.
Look-only: nothing was built or changed in the app or the database. The live
DB was read with `select` only. Dev server started on port 3100 (login page
only — no real password was entered, so signed-in screens were checked by
reading the code and the DB, not by clicking).

## 1. Why the spare-parts "Order list" and "Past orders" buttons are missing

Both buttons exist and work. They are hidden for anyone who is not head or
organizer.

- `components/spare-parts/spare-parts-view.tsx:486` wraps both buttons in
  `{manager && ( ... )}`; `manager` = `isManager(profile)` = role `head` or
  `organizer` (`lib/permissions.ts`).
- Live profiles: Abdulmuin = head, Merve = organizer. **Ahmed Arslan (the
  user's login) and every other person is `engineer`**, so they see neither
  button. Engineers do not get them even with `can_edit = true`.
- The database already lets everyone *read* orders (`order_lists read` policy
  is `using (true)`) and only approvers write. So "Past orders" could be shown
  read-only to engineers with no DB change. "Order list" (creating) must stay
  manager-only, as the write policy requires.
- Live data: 6 order lists, 51 items, all created by someone. They are only
  reachable through that hidden button.

Decision needed from the user: should engineers see "Past orders" read-only?

## 2. Other things hidden by role or screen size

| Control | Where | Hidden when |
|---|---|---|
| Notes, Report templates, Team pages | sidebar, `components/app-shell.tsx:157` | not head (by design) |
| Delete company/brand | spare-parts toolbar, line 476 | not manager, **and** on phones (`hidden md:`) |
| "New company" | spare-parts toolbar, line 513 | on phones (`hidden md:`); engineers still see it on desktop even though only managers can write companies |
| Brand dropdown | spare-parts toolbar | on phones (replaced by filter chips) |
| Approve / reject a part | spare-parts rows, lines 605 / 687 | not manager |
| Approve a customer | `customers/customer-modal.tsx:310` | not manager |
| Order edit / delete inside Past orders | `order-list.tsx:335,344` | `canEdit` false |

Not a bug, but worth a decision: the sidebar has 8 items for everyone, 11 for
head. On a phone only the bottom tabs show; the rest go into a "more" sheet
(`app-shell.tsx:502`), so some screens are two taps away.

## 3. Database tables with no screen

Checked by searching `app/`, `components/`, `lib/` for each table.

| Table | Rows (live) | Status |
|---|---|---|
| `task_comments` | – | **No code uses it at all.** Table exists, no comment box on tasks. |
| `task_templates` | – | **No code uses it.** No "task from template" anywhere. |
| `maintenance_schedules` | 0 | Legacy, replaced by agreements. Safe to ignore or drop later. |
| `notifications` | – | Used (bell), 2 files. |
| `shared_links` | – | Used on Home card + actions. |
| `push_subscriptions` / `push_config` | – | Used by push flush route. |
| `cities`, `machine_models` | – | Used by pickers only; **no screen to add or edit them** (data is edited by SQL or inline). Worth checking. |
| `app_settings` | – | Used (company header/branding). |

Everything else (customers 225, spare_parts 369, tasks 169, service_reports 18,
agreements 11, agreement_visits 81, customer_machines 165, documents 3, notes 2,
order_lists 6) has a screen.

## 4. Things in PROJECT_STATE / memory that are still open

From the service-report plan (memory + `PROJECT_STATE.md`): photos on reports
(overtime/report photos migration exists, check UI), auto-reminders for unsigned
links, blocking "Done" without a signed report, converting old "Rapor" photos,
Arabic on the customer page. Not re-verified here.

## 5. Suggested next steps (not done)

1. Show "Past orders" to engineers read-only (one condition + `canEdit={manager}`
   is already passed, so the modal already supports read-only).
2. Decide whether engineers get the "Order list" button at all.
3. Hide "New company" from non-managers (it would fail at the DB).
4. Decide on task comments and task templates: build or drop the tables.
5. Sign in as each role in the browser and click through to confirm — needs a
   test account or the user logging in on the pane.

## Verification limits

- Did not log in, so no screenshots of signed-in pages.
- Row counts for several tables show `-1` in `reltuples` (never analysed); only
  the counts quoted above came from `count(*)`.
