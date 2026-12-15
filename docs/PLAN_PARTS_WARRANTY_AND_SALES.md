# Plan: warranty pieces in order lists + direct spare-part sales

Written 2026-12-15. **BUILT 2026-12-15** (see "Built" at the bottom). The rest of this file
is the agreed design.

## Part A — Warranty pieces on an order list (head only)

Today an order list line is `part + quantity`. Wanted: on a line, say how many
of the quantity are **under warranty**, e.g. XTC_10 × 10, of which 2 warranty.

- Head only sees/edits the warranty number. Organizer does not (to confirm).
- Line shows "10 pcs (2 warranty)". The PDF shows both numbers so the supplier
  knows 2 are claimed under warranty and 8 are paid.
- Rule: 0 ≤ warranty ≤ quantity.
- Data: one new column `warranty_quantity int default 0` on `order_list_items`
  (additive, old orders stay valid as 0 warranty). RLS stays as is; the
  head-only part is enforced in the server action, not only the UI.
- Touches: order modal, past-order edit modal, order PDF (`app/print/order`,
  `app/api/orders`).

## Part B — Direct sale of spare parts (head + organizer)

New button next to "New" on the spare-parts page (working name **Sale**;
Turkish **Satış**, and it matches the "Satış" wording a shop would use — name to
confirm). Opens a pop-up like the "New" one:

1. **Who bought it:** name, phone, company (optional), address (optional, "if
   needed"). Pick an existing customer or type a walk-in person.
2. **Which parts:** pick spare parts with quantity (same picker as the order
   list), optional price per line.
3. Saving **removes the quantities from stock right away**, no task needed and
   no manual edit. The stock change is written as part of the same save so the
   count can't drift (same idea as the existing task-parts trigger).
4. **Past sales** screen next to it, like "Past orders": list of every sale,
   open one to see it, edit/delete if allowed.
5. Per sale: **Receipt (makbuz) PDF** — same look as the order-list PDF, with
   the buyer, the parts, quantities, prices, number and date.
6. Per sale: a **"Accountant confirmed this removal?"** button. Until pressed,
   the sale shows a **dot** (in the past-sales list and, I suggest, a count on
   the Sale button). Pressing it records who and when.

Data (proposed, new tables, nothing existing changes):
- `part_sales` — number, buyer name/phone/company/address, notes,
  `accountant_confirmed_at`, `accountant_confirmed_by`, created_by, created_at.
- `part_sale_items` — sale id, part id (nullable if the part is deleted), snapshot
  of number/name, quantity, unit price.
- Stock: trigger subtracts on insert, adds back on delete / quantity edit.
- RLS: head + organizer write; read for the same (to confirm).
- Audit log entry like other tables.

## Decisions (user, 2026-12-15)

1. Warranty field: head **and** organizer; warranty count is shown on the PDF.
2. Name: **Sell** (there is a price box, so it is always a sale).
3. Price per line, currency chosen per sale: **lira or euro**.
4. Buyer: typing in the customer box lists existing customers; a new name
   creates the customer automatically.
5. The receipt (makbuz) is for the accountant and for Mars (not a legal tax
   document).
6. Accountant confirmation: head and organizer can press it; a **reminder** is
   wanted while it is unconfirmed.
7. Sale bigger than stock: **blocked**.
8. Sales can be edited by head and organizer.
9. Engineers: no access to sales at all.
10. Numbering: **SL-2026-0001**.

## More decisions (user, 2026-12-15, round 2)

- A sale line has an **"under warranty"** option (free piece, price 0).
- Reminder: **one day after** the sale. It stays until the head or organizer
  confirms; it appears in the **approval section** (same place as pending
  parts/customers), not only as a dot.
- New buyer needs **name + phone**.
- The **head can still edit** a sale after the accountant confirmed it.
- Price **prefilled** from the part, editable.

## Still open

- Should walk-in buyers become entries in the Customers list? My advice: **no**.
  They bought one part and have no machine, so they would fill the list with
  people who never need a task, agreement or report. Proposal: a small
  separate "buyers" list (name + phone) used for autocomplete, and existing
  customers are also searchable in the same box. A buyer who later buys a
  machine can be promoted to a customer with one click.
- Does the organizer edit a sale after confirmation too, or head only? (Read
  as head only.)

## Built (2026-12-15)

Migration `supabase/migrations/20261215000000_parts_sales_and_order_warranty.sql`
(rollback in `supabase/rollbacks/`). **Applied to the LIVE DB** after a backup
(`scripts/backup.sh`). Purely additive.

- **Order lists:** `order_list_items.warranty_quantity` (0..quantity). Small
  "Warranty" number next to the quantity in the new-order review and the edit
  screen; shown on the order PDF only when at least one line has warranty.
  Head and organizer (the people who can edit orders).
- **Sell** (button next to New, head + organizer): `components/spare-parts/sale.tsx`,
  server actions in `app/(app)/spare-parts/sale-actions.ts`. Buyer box searches
  customers and earlier buyers; a new name + phone creates a **buyer**
  (separate `buyers` table, not the customer list). Currency lira/euro per sale.
  Line ⋯ menu: "Under warranty (free)" / Remove. Price prefilled from the part
  only for euro sales (part prices are euro). Over-stock is refused.
- **One transaction:** `save_part_sale()` saves buyer, sale, lines and stock
  together; triggers take stock out, put it back on edit/delete, and block a
  sale larger than stock.
- **Past sales:** list with orange dot while the accountant has not confirmed,
  "Did you confirm this parts removal with the accountant?" button, receipt PDF
  (`/api/sales/[id]/pdf`, `/print/sale/[id]`, TR/EN), edit, delete (stock returns).
- **Lock:** after confirmation only the head can edit, delete or undo
  (trigger `part_sales_lock`, not just the UI).
- **Reminder:** a day after the sale, unconfirmed sales appear in Home "Needs you
  now" (head + organizer), linking to Past sales. Number format SL-2026-0001.

Tested on the live DB with a throw-away sale (stock 3 → 2 → 3, confirm, PDF,
Home reminder), then deleted; sequence reset so the first real sale is
SL-2026-0001. `audit_log` keeps the test rows (it cannot be cleaned).

Known limits / not done:
- The Sell part search uses the parts loaded on the page, so with a brand
  filter selected only that brand's parts are searchable.
- No bell notification for the reminder, only the Home row and the dot.
- A buyer is not yet promotable to a customer with one click.
- Sales do not appear in a customer's history.
- Engineers see none of it (by decision).

**Deployed to live 2026-12-15** (commit 9e71b3c): backup first, then build, restart on port 3000.
