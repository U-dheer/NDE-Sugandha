# Sales Representative Field Flow
## Knowledge Transfer Document

**System:** Siyal Foods ERP — Sales Force Automation (SFA) Module  
**Prepared by:** NIOLLA Technology Solutions  
**Date:** 2026-05-06  
**Version:** 1.0  
**Audience:** Client team, QA testers, onboarding trainers

---

## Table of Contents

1. [What This Module Does](#1-what-this-module-does)
2. [Who Can Use It](#2-who-can-use-it)
3. [Complete Navigation Flow](#3-complete-navigation-flow)
4. [Screen-by-Screen Guide](#4-screen-by-screen-guide)
   - 4.1 [Login](#41-login)
   - 4.2 [Sales Rep Dashboard](#42-sales-rep-dashboard)
   - 4.3 [Routes List](#43-routes-list)
   - 4.4 [Shops in a Route](#44-shops-in-a-route)
   - 4.5 [Shop Dashboard (9 Tiles)](#45-shop-dashboard-9-tiles)
   - 4.6 [Invoice Wizard — Step 1: Product Selection](#46-invoice-wizard--step-1-product-selection)
   - 4.7 [Invoice Wizard — Step 2: Payment](#47-invoice-wizard--step-2-payment)
   - 4.8 [Invoice Wizard — Step 3: Confirm & Print](#48-invoice-wizard--step-3-confirm--print)
   - 4.9 [Cash Collection](#49-cash-collection)
5. [Business Logic & Formulas](#5-business-logic--formulas)
6. [Stock Deduction Logic](#6-stock-deduction-logic)
7. [Credit Limit Logic](#7-credit-limit-logic)
8. [Payment Type Behaviour](#8-payment-type-behaviour)
9. [Data Safety — What Happens on Network Drop](#9-data-safety--what-happens-on-network-drop)
10. [Error Scenarios & What the Rep Sees](#10-error-scenarios--what-the-rep-sees)
11. [Admin Prerequisites (Setup Before Use)](#11-admin-prerequisites-setup-before-use)
12. [URL Reference](#12-url-reference)
13. [Glossary](#13-glossary)

---

## 1. What This Module Does

This module gives a **field sales representative** a dedicated mobile-friendly journey to:

- Browse the shops on their assigned routes
- View each shop's credit standing, outstanding invoices, and history
- Create a full sales invoice in 3 steps (Products → Payment → Confirm)
- Collect cash or cheque payments against existing outstanding invoices
- Print or save the invoice as a PDF directly from their phone

This is **completely separate** from the admin/accountant invoice flow. A sales rep never sees back-office data outside their own routes and shops.

---

## 2. Who Can Use It

| Role | Access |
|------|--------|
| `sales_rep` | Full access to all rep field flow pages |
| `agent` | Same as sales_rep |
| `admin` | Can see all data but uses the admin invoice flow |
| `accountant` | No access to rep field pages |
| `warehouse` | No access to rep field pages |

**Route scoping:** A rep only sees shops that belong to routes assigned to them by the admin. If a route is not assigned, its shops will not appear.

---

## 3. Complete Navigation Flow

```
[Login]
    │
    ▼
[Sales Rep Dashboard]          /dashboard
    │  tap "Routes" tile
    ▼
[Routes List]                  /rep/routes
    │  tap a route
    ▼
[Shops in Route]               /rep/routes/:routeId
    │  tap a shop
    ▼
[Shop Dashboard — 9 Tiles]     /rep/routes/:routeId/shops/:shopId
    │
    ├─ tap "Sales Invoice"
    │       ▼
    │  [Step 1: Product Selection]    /rep/routes/:routeId/shops/:shopId/invoice
    │       ▼ tap NEXT
    │  [Step 2: Payment]              /rep/routes/:routeId/shops/:shopId/invoice/payment
    │       ▼ tap NEXT
    │  [Step 3: Confirm & Print]      /rep/routes/:routeId/shops/:shopId/invoice/confirm
    │       ▼ tap Confirm
    │  [Success Screen + Print]
    │
    └─ tap "Cash Collect"
            ▼
       [Cash Collection]             /rep/routes/:routeId/shops/:shopId/collect
```

---

## 4. Screen-by-Screen Guide

---

### 4.1 Login

**URL:** `/login`

1. Rep enters their **username** and **password**.
2. System checks credentials and detects the role (`sales_rep` or `agent`).
3. Redirects automatically to the **Sales Rep Dashboard**.

> **Note:** If the rep sees an "Unauthorized" screen, their account has not been assigned the correct role. Contact admin.

---

### 4.2 Sales Rep Dashboard

**URL:** `/dashboard`

The dashboard is the rep's home screen. It shows:

#### Header
- Rep's full name
- Today's date (weekday, day, month, year)

#### Tab Selector
Three tabs toggle which KPIs are displayed:
- **Daily Achievements** — today's outlet visits, item reach, cancellation ratio
- **Monthly Achievements** — sales MTD, sales WTD, invoices, outstanding AR
- **Custom KPI** — today's total sales, invoices, outstanding

#### Target vs Achievement (donut chart)
- A circular progress chart showing % of monthly target achieved
- Target is currently calculated as 120% of sales MTD (will be replaced by a target system)

#### Navigation Tiles (6 tiles)
| Tile | Goes to |
|------|---------|
| Routes | Routes List |
| Shop | All Shops list |
| Debtors | Invoices list (filtered to rep's routes) |
| Pre-Sales | New Sales Reference form |
| Loading | Loading Sheets list |
| Returns | Returns list |

#### Quick Actions (bottom shortcut row)
My Routes, New Invoice, Sales Return, Outlets, Loading

#### Recent Invoices
Last 8 invoices across all shops on the rep's routes.

---

### 4.3 Routes List

**URL:** `/rep/routes`

Displays all **sales routes assigned to this rep**.

Each route card shows:
- Route name
- Region / area
- An arrow indicating it is tappable

**Action:** Tap any route to see its shops.

> If the list is empty, the admin has not yet assigned any routes to this rep. Go to Admin → Sales Routes and assign the route to the rep's salesperson profile.

---

### 4.4 Shops in a Route

**URL:** `/rep/routes/:routeId`

Displays all **active shops on the selected route**.

#### Action Bar
- **Touch to Scan Outlet** — QR scan (mobile app feature, shows info toast on web)
- **+ New Shop** — links to the admin shop creation form

#### Search
Real-time filter across shop name, owner name, and address.

#### Each Shop Card Shows
- Sequential number (order in the list)
- Shop name
- Owner name
- Address (truncated)
- Category tag (e.g. Silver, Gold)
- Next Visit date tag
- Maps button (opens Google Maps with the shop address)
- Chevron → tap to enter the shop

**Action:** Tap a shop card to go to its Shop Dashboard.

---

### 4.5 Shop Dashboard (9 Tiles)

**URL:** `/rep/routes/:routeId/shops/:shopId`

This is the rep's view of a specific outlet. It has two sections:

---

#### Shop Info Card

| Field | What It Shows | Source |
|-------|--------------|--------|
| Category | Customer category name (e.g. Silver, Gold) | `customer_categories.name` |
| Credit Limit | Maximum credit allowed for this customer | `customers.credit_limit` |
| Discount | Category discount percentage applied to all invoices | `customer_categories.default_discount_percent` |
| Outstanding | Total unpaid balance across all open/partial invoices | Sum of `balance_due` |
| ACL | Available Credit Limit = Credit Limit − Outstanding − Pending Cheques | Calculated |
| ACL % | `(ACL / Credit Limit) × 100` — shown in green/amber/red | Calculated |
| Open Invoices | Count of invoices with status open or partial | Counted |
| Overdue | Count and total amount of invoices past their due date | `due_date < today` |
| Last Visit | How many days since the last invoice was created for this shop | `MAX(invoice_date)` |
| Pending Cheques | Total value and count of cheques not yet cleared | `post_dated_cheques` where `status = pending` |
| Next Visit | Scheduled next visit date | `shops.next_visit_date` |
| Address | Full address with Google Maps link | `shops.address` |

**Colour indicators:**
- ACL %: Green ≥ 40%, Amber 20–39%, Red < 20%
- Outstanding: Red if > 0, Green if zero

---

#### 9 Action Tiles

| # | Tile | What It Does |
|---|------|-------------|
| 1 | **Pre-Sales Order** | Opens the sales reference creation form (draft order, no stock deducted) |
| 2 | **Sales Invoice** | Launches the 3-step invoice wizard |
| 3 | **Return Invoice** | Opens the returns form (existing flow) |
| 4 | **Asset Eye** | Coming soon — asset tracking |
| 5 | **Lost Call** | Records a visit where no sale was made (shows a note input, saves confirmation) |
| 6 | **Previous Transactions** | Modal showing last 20 invoices for this shop |
| 7 | **Previous Old Transactions** | Same modal (same data) |
| 8 | **Image Upload** | Coming soon — visit photo uploads |
| 9 | **Cash Collect** | Opens the standalone cash collection screen |

---

### 4.6 Invoice Wizard — Step 1: Product Selection

**URL:** `/rep/routes/:routeId/shops/:shopId/invoice`

This is the first step of creating a new invoice.

---

#### Sticky Header (always visible at top)

```
← [Shop Name]                              🔍
  This Bill: Rs 2,540.00   ACL after: Rs 550.00
  ████████████████░░░░░░░░░░  [credit bar]
  🔍 Search products...
```

| Header Element | What It Shows |
|----------------|--------------|
| Back arrow + Shop name | Tapping goes back to Shop Dashboard |
| Step dots (● ○ ○) | Shows current step (Step 1 of 3) |
| This Bill | Running total of all selected items — updates live as rep types |
| ACL after | Available credit after this bill = `available_credit − bill_total` (turns red if negative) |
| Credit bar | Visual bar: `(outstanding + bill_total) / credit_limit` — green → amber → red |
| Search | Filters product list by name or SKU |

---

#### Category Filter Tabs

Horizontal scrollable tabs showing all product categories:
```
[ All ]  [ SPICES ]  [ FLOUR-(FINISHED) ]  [ SOYA ]  [ SALT ]  ...
```
Tap a tab to filter products to that category. Tap **All** to see everything.

---

#### Product Cards

Each product appears as a card:

```
┌────────────────────────────────────────────────┐
│ Turmeric 25g 40*1 - MRP-130          Rs 116.00 │
│ PFGC004001   STK 518.0                          │
│ cs (40): [  2  ]    pcs: [  0  ]   = 80 pcs    │
│                                     Rs 9,280.00 │
└────────────────────────────────────────────────┘
```

| Field | Meaning |
|-------|---------|
| Product name | Full product name from the database |
| Rs 116.00 (green) | **Billing price** = `default_selling_price × (1 − discount% / 100)` |
| SKU | Product code (e.g. PFGC004001) |
| STK | Rep's current available stock for this product |
| cs (40) | Cases input. The number in brackets is the **case size** (e.g. 40 means 1 case = 40 pieces) |
| pcs | Individual pieces on top of full cases |
| = 80 pcs | Calculated total: `(cs × case_size) + pcs` — appears when qty > 0 |
| Line total | `qty × billing_price` — appears when qty > 0 |

Cards with any quantity entered turn **green** to make them easy to spot while scrolling.

---

#### Entering Quantities

The rep enters two numbers per product:
- **cs** (cases) — whole cases. Each case = `case_size` pieces.
- **pcs** — extra individual pieces on top of the cases.

**Example:** Product has `case_size = 40`
- Rep enters cs = 2, pcs = 5
- Total qty = `(2 × 40) + 5 = 85 pieces`

The rep can enter **only pcs** (leave cs = 0) if buying less than a full case.

---

#### Bottom Footer (sticky)

```
3 items · Rs 9,280.00          [ Payment → ]
```

- Shows count of selected items and running total
- **NEXT button** is disabled until at least one product has qty > 0
- On tap: **saves the entire draft to browser storage** (sessionStorage) and goes to Step 2

---

**What is saved at this step:**
All selected items, quantities, calculated totals, shop context, and discount information.

---

### 4.7 Invoice Wizard — Step 2: Payment

**URL:** `/rep/routes/:routeId/shops/:shopId/invoice/payment`

---

#### Sticky Header

```
← Products                           ○ ● ○
  Previous: Rs 8,000   This Bill: Rs 9,280
  ████████████████████████░░  Rs 17,280 (97%)
```

Shows how the new bill adds to existing outstanding relative to the credit limit.

---

#### Payment Method Selection

Three buttons — tap to select one:

| Method | Meaning | Fields Required |
|--------|---------|----------------|
| **Cash** | Full payment at the time of invoice | None |
| **Credit** | No payment now; full balance goes on account | Due Date |
| **Cheque** | Cheque given to rep; recorded as pending | Cheque Amount, Cheque No., Bank, Cheque Date, Due Date |

---

#### Cheque Fields (only shown when Cheque is selected)

| Field | What to Enter |
|-------|--------------|
| Cheque Amount (Rs) | Face value of the cheque |
| Cheque No. | The number printed on the cheque |
| Bank | Name of the bank (e.g. BOC, Sampath, Commercial) |
| Cheque Date | Date printed on the cheque |

---

#### Next Visit Date

Pre-filled to today + 14 days. Rep can change this. This date will be saved on the shop record when the invoice is confirmed.

#### Due Date (Credit / Cheque only)

Pre-filled to today + 30 days. This is when the customer is expected to pay.

---

#### Outstanding Invoices (reference only)

Lists the last 5 outstanding invoices for this shop so the rep can see what is already owed. **This section is informational only** — it does not apply payments. To collect payment on existing invoices, use the **Cash Collect** tile.

---

#### Bottom Footer

```
[ ← Back ]              [ Review → ]
```

- **Back** returns to Step 1 with all item selections preserved
- **Review** is disabled if required fields are not filled
- On tap: updates the draft in sessionStorage and goes to Step 3

---

### 4.8 Invoice Wizard — Step 3: Confirm & Print

**URL:** `/rep/routes/:routeId/shops/:shopId/invoice/confirm`

---

#### Invoice Preview

A receipt-style preview of the full invoice:

```
  Invoice Preview                    06/05/2026
  Ruupasingha Stores
  37/1, Deekirimadawala, Arangala
  ─────────────────────────────────────────────
  Items
  Turmeric 25g 40*1   2cs × Rs 116   Rs  9,280.00
  Chilli Powder 50g   1cs × Rs  67   Rs     67.00
  ─────────────────────────────────────────────
  Net Total                          Rs  9,347.00
  ─────────────────────────────────────────────
  Payment (cash)                     Rs  9,347.00
  ─────────────────────────────────────────────
  Next Visit: 20/05/2026
```

---

#### Confirm Button

When the rep taps **Confirm**, the system sends **one single request** to the server:

```
POST /api/rep/invoice
```

Inside this single request, the server performs **everything in one database transaction**:

1. Creates a sales reference (draft order)
2. Calculates pricing with category discount
3. Checks credit limit (blocks if insufficient and no override)
4. Deducts stock (rep's own stock first, falls back to marketing store)
5. Assigns a sequential invoice number (e.g. `INV-2026-00045`)
6. Creates the invoice record
7. If payment is by cheque: records a post-dated cheque linked to the invoice
8. Updates the shop's next visit date
9. Marks the sales reference as submitted

**If anything fails** (no stock, over credit limit, connection error), **nothing is saved** — the entire transaction is rolled back. The rep sees an error message and can retry safely.

---

#### Success Screen

After successful confirmation:

```
        ✅ Invoice Created

         INV-2026-00045
    Ruupasingha Stores · 06/05/2026

    [full invoice preview]

  [ 🖨 Print / Save PDF ]   [ Done ]
```

- **Print / Save PDF** — triggers the browser's native print dialog. On mobile, this allows saving as PDF.
- **Done** — returns to the Shop Dashboard. The browser storage draft is cleared.

---

#### Edit Button

If the rep spots a mistake, tapping **← Edit** goes back to Step 2 (payment screen). From there they can go back to Step 1 (products). **All selections are preserved** because the draft is in sessionStorage.

---

### 4.9 Cash Collection

**URL:** `/rep/routes/:routeId/shops/:shopId/collect`

This screen is for collecting payments on **existing unpaid invoices** — separate from creating a new invoice.

---

#### Header

```
← [Shop Name]           Cash Collection
  Total Outstanding: Rs 18,450.00
```

---

#### Invoice List

All outstanding (open / partial) invoices for this shop, sorted by due date (oldest first):

```
┌───────────────────────────────────────────┐
│ INV-2025-00123             open           │
│ Due: 2025-08-16                           │
│ Total: Rs 5,000  Paid: Rs 0  Bal: Rs 5,000│
│                                           │
│         [ 💵 Collect Payment ]            │
└───────────────────────────────────────────┘
```

---

#### Collection Modal

Tapping **Collect Payment** opens a modal overlay:

```
Collect Payment
INV-2025-00123 · Balance Rs 5,000.00

[ 💵 Cash ]  [ 📄 Cheque ]

Amount (Rs):  [ 5,000.00 ]

[ Cancel ]   [ Confirm Rs 5,000.00 ]
```

If **Cheque** is selected, additional fields appear:
- Cheque No., Bank, Cheque Date

---

#### What Happens on Confirm

| Scenario | Outcome |
|----------|---------|
| Amount = full balance | Invoice status changes to **paid** |
| Amount < balance | Invoice status stays **partial**, `amount_paid` increases, `balance_due` decreases |
| Amount > balance | **Blocked** — error shown, rep must correct the amount |
| Payment mode = cheque | A post-dated cheque record is created, linked to the invoice |

After each collection, the list **refreshes automatically** to show the updated balance. The rep can collect multiple invoices in the same visit one by one.

---

## 5. Business Logic & Formulas

### Billing Price

```
billing_price = default_selling_price × (1 − category_discount_percent / 100)
```

**Example:** Product default price Rs 130, category discount 10%
```
billing_price = 130 × (1 − 10/100) = 130 × 0.9 = Rs 117.00
```

The discount is applied at the **customer category level** — all shops in the same category get the same discount. Individual product prices are not changed.

---

### Quantity Calculation (cs + pcs)

```
total_qty = (cs × case_size) + pcs
```

**Example:** Case size = 40, rep enters cs=2, pcs=5
```
total_qty = (2 × 40) + 5 = 85 pieces
```

---

### Line Total

```
line_total = total_qty × billing_price
```

---

### Bill Total (running total in Step 1 header)

```
bill_total = Σ line_total for all selected products
```

---

### Available Credit Limit (ACL)

```
ACL = credit_limit − outstanding_balance − pending_PDC_total
```

Where:
- `outstanding_balance` = sum of `balance_due` on all open/partial invoices
- `pending_PDC_total` = sum of `face_amount` on all pending post-dated cheques

---

### ACL After This Bill (shown in Step 1 header)

```
acl_after = available_credit − bill_total
```

If this goes negative, the credit bar turns red. The rep can still proceed unless the system blocks due to credit rules.

---

### Credit Bar Percentage

```
bar_pct = (outstanding_balance + bill_total) / credit_limit × 100
```

Colour: green ≤ 70%, amber 70–90%, red > 90%

---

## 6. Stock Deduction Logic

When an invoice is confirmed, the system deducts stock using **FIFO (First In, First Out)**:

### Step 1 — Check Rep's Own Stock
The system checks if the rep has enough of their own stock (loaded from the warehouse via loading sheets).

### Step 2 — Deduct from Rep Stock (if sufficient)
If the rep's stock covers the full quantity, it is deducted from their batches in order of oldest batch first.

### Step 3 — Fall Back to Marketing Store
If the rep's stock is **not sufficient** for the full quantity, the system automatically deducts from the marketing/finished goods store instead.

### What This Means for the Rep
- The **STK** figure on each product card in Step 1 shows the rep's current stock at the time they loaded the page. It is a live snapshot — it may decrease slightly if another invoice is processed between loading and confirming.
- If the rep's stock drops to zero between Step 1 and Step 3, the system falls back to warehouse stock automatically. The invoice still goes through.
- If **all** stock (rep + marketing) is zero, the server returns an error: *"Insufficient stock for [product name]"* — the invoice is blocked and nothing is saved.

---

## 7. Credit Limit Logic

When the rep taps **Confirm** on Step 3, the server checks credit before creating the invoice.

### Credit Check Rules

```
credit_needed = balance_due on this invoice (= 0 for cash, = full amount for credit, = remainder for cheque)

if credit_needed > 0:
    if active credit override exists for this customer today → ALLOW
    elif available_credit >= credit_needed → ALLOW
    else → BLOCK with error "Insufficient credit for this sale"
```

### What the Rep Sees When Blocked
An error message appears on Step 3:
> *"Insufficient credit for this sale"*

**Options:**
1. Go back and change payment to **Cash** (credit needed = 0)
2. Have the admin create a **credit override** for this customer (Admin → Credit Settings)

---

## 8. Payment Type Behaviour

| Payment Type | Invoice Status | amount_paid | balance_due | PDC Created |
|-------------|---------------|-------------|-------------|-------------|
| **Cash** | `paid` | = total_amount | `0.00` | No |
| **Credit** | `open` | `0.00` | = total_amount | No |
| **Cheque** | `partial` | = cheque_amount | = total − cheque | Yes |

### Cheque Payment Detail
When cheque is selected:
- The invoice is created as **partial** (cheque amount treated as partial payment)
- A `post_dated_cheques` record is created with: cheque number, bank, cheque date, face amount, and a link back to this specific invoice
- The cheque shows up in the shop's **Pending Cheques** count on the shop info card
- When the cheque clears (handled by admin), the invoice is updated to paid

---

## 9. Data Safety — What Happens on Network Drop

The invoice wizard is designed to handle **mobile network interruptions** safely.

### sessionStorage Draft

From the moment the rep taps NEXT on Step 1, a **draft is saved to the browser's sessionStorage** under the key:
```
rep-invoice-draft-{shopId}
```

This draft is:
- **Written** when the rep taps NEXT on Step 1 or Step 2
- **Updated** when the rep navigates back and changes something
- **Restored** automatically if the rep returns to any wizard step
- **Cleared** only when the invoice is successfully confirmed

### What This Means in Practice

| Scenario | What Happens |
|----------|-------------|
| Rep gets a phone call, browser tabs refresh | Draft is restored when they return to the wizard |
| Rep navigates back to Step 1 from Step 2 | All product selections are still there |
| Network drops on Step 3 before Confirm tap | Nothing was sent — no invoice was created. Rep taps Confirm again safely. |
| Network drops **during** Confirm (server received the request) | Server either completes fully or rolls back fully. Rep may see an error. If they retry and the server already created the invoice, the retry will fail with "insufficient stock has already been deducted" — they should check Previous Transactions before retrying. |

### The Single-Request Guarantee

The entire invoice creation (reference + submit + stock + PDC) happens inside **one database transaction**. There is no partial state where a draft exists without an invoice. Either the whole invoice is created, or nothing is.

---

## 10. Error Scenarios & What the Rep Sees

| Error | Cause | What Rep Sees | What to Do |
|-------|-------|--------------|------------|
| Insufficient credit | Balance would exceed credit limit | Error on Step 3 — "Insufficient credit for this sale" | Change payment to Cash, or ask admin for credit override |
| Insufficient stock | Product is out of stock in all stores | Error on Step 3 — "Insufficient stock for [Product]" | Remove the out-of-stock product from the order |
| Shop not on your route | Rep is trying to invoice a shop not assigned to their route | Error on Step 3 — "Shop is not on your route" | Admin needs to check route assignment |
| No salesperson profile | Rep's user account is not linked to a salesperson record | Error — "No salesperson profile for this user" | Admin must create a salesperson record and link the user account |
| Network timeout | Internet connection lost | Error on Step 3 with retry button | Tap Confirm again (safe to retry) |
| Amount > balance | Cash collect amount entered is more than what is owed | Error in modal — "Amount must be between 0.01 and Rs X" | Enter the correct amount |

---

## 11. Admin Prerequisites (Setup Before Use)

Before a sales rep can use this module, an admin must complete the following in the system:

### 1. Create User Account
Admin → Users → Create User  
Set role to `sales_rep`

### 2. Create Salesperson Profile
Admin → Salespersons → New Salesperson  
Link the salesperson to the user account created above

### 3. Create Customer Categories
Admin → Customer Categories  
Set: Category name, Discount %, Credit Limit template

### 4. Create Sales Routes
Admin → Sales Routes  
Assign a salesperson to each route

### 5. Create Shops
Admin → Shops  
Assign each shop to a route and a customer category

### 6. Load Stock for the Rep
Admin → Loading Sheets → New Loading Sheet  
Select the rep and add products. Approve the sheet.  
Then: Admin → Unloadings → New Unloading → accept the loaded stock into the rep's stock store.

### 7. Set Product Case Sizes
Admin → Products → Edit each product  
Set the `case_size` field (e.g. 40 for "40 pieces per case")  
Default is 1 (no case grouping)

---

## 12. URL Reference

| Screen | URL |
|--------|-----|
| Login | `/login` |
| Sales Rep Dashboard | `/dashboard` |
| Routes List | `/rep/routes` |
| Shops in a Route | `/rep/routes/:routeId` |
| Shop Dashboard | `/rep/routes/:routeId/shops/:shopId` |
| Invoice Step 1 (Products) | `/rep/routes/:routeId/shops/:shopId/invoice` |
| Invoice Step 2 (Payment) | `/rep/routes/:routeId/shops/:shopId/invoice/payment` |
| Invoice Step 3 (Confirm) | `/rep/routes/:routeId/shops/:shopId/invoice/confirm` |
| Cash Collection | `/rep/routes/:routeId/shops/:shopId/collect` |

### Backend API Endpoints (for developer reference)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| `GET` | `/api/rep/products` | Products with rep's current stock levels |
| `POST` | `/api/rep/invoice` | Create + submit invoice (atomic) |
| `GET` | `/api/shops/:id/dashboard-summary` | Overdue, last visit, pending cheques |
| `POST` | `/api/invoices/:id/collect-payment` | Record cash/cheque against existing invoice |

---

## 13. Glossary

| Term | Meaning |
|------|---------|
| **ACL** | Available Credit Limit — how much credit the shop still has left |
| **Outstanding** | Total unpaid balance across all open and partial invoices |
| **Overdue** | Invoices where the payment due date has already passed |
| **PDC** | Post-Dated Cheque — a cheque dated in the future, not yet cleared |
| **Sales Reference** | An internal draft order record. Every invoice in this system is backed by a sales reference. |
| **FIFO** | First In First Out — the oldest stock is deducted first |
| **Case Size** | Number of individual pieces in one case (e.g. case_size=40 means 1 case = 40 pieces) |
| **cs** | Cases — the number of full cases ordered |
| **pcs** | Pieces — individual units ordered on top of full cases |
| **Billing Price** | The actual price charged after applying the category discount to the default selling price |
| **sessionStorage** | Browser-level temporary storage — saves the wizard draft so it survives phone calls, backgrounding, and accidental navigation |
| **Credit Override** | An admin-approved exception that allows a sale even when the customer is over their credit limit |
| **MTD** | Month To Date — running total from the 1st of the current month |
| **WTD** | Week To Date — running total from the start of the current week |
| **Route** | A named collection of shops assigned to one sales rep |

---

*Document prepared by NIOLLA Technology Solutions*  
*For support: niollapvtltd@hotmail.com*
