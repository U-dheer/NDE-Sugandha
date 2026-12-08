# Sales Rep Field Flow — Analysis & Build Plan
**Prepared by:** NIOLLA Technology Solutions  
**Date:** 2026-05-06  
**Client:** Siyal Foods  
**Reference:** Client WhatsApp images (2026-04-30, 2026-05-02)

---

## 1. What This Is

The client wants a **Sales Force Automation (SFA) field flow** — a dedicated invoicing wizard
that a sales rep uses on their phone while physically visiting shops on their route.

This is **different from the admin/accountant invoice flow**. The rep never touches the
back-office tables. Their entire journey is:

```
Dashboard → Routes → Shops → Shop Dashboard → Invoice Wizard → Confirm & Print
```

---

## 2. Current System vs Client Requirement

### 2.1 What Is Already Built

| Screen | Page File | Status |
|---|---|---|
| Sales Rep Dashboard (KPI donut, Daily/Monthly/Custom tabs, nav tiles) | `SalesRepDashboard.jsx` | ✅ Built |
| Routes list | `RepRoutes.jsx` | ✅ Built |
| Shops list within a route (search, maps link, customer code) | `RepRouteShops.jsx` | ✅ Built |
| Shop action tiles (8 buttons) | `RepShopActions.jsx` | ✅ Built |
| Lost Call modal | `RepShopActions.jsx` | ✅ Built (stub — just toast) |
| Previous Transactions modal | `RepShopActions.jsx` | ✅ Built |
| Shop info card (credit limit, outstanding, next visit) | `RepShopActions.jsx` | ✅ Built |

### 2.2 The Critical Missing Piece

When a rep taps **"Sales Invoice"** today → they land on `/invoices`  
(the full admin invoice list — completely wrong for a field rep on mobile).

**The entire in-shop invoicing wizard does not exist yet.**

---

## 3. Complete Flow the Client Wants

### Navigation Hierarchy

```
[Rep Dashboard]
      │
      ▼
[Routes List]          — all routes assigned to this rep
      │ tap a route
      ▼
[Shops List]           — shops on that route (with address, customer code, distance)
      │ tap a shop
      ▼
[Shop Dashboard]       — credit info + 8 action tiles
      │ tap "Sales Invoice"
      ▼
[STEP 1 — Product Selection]
      │ tap NEXT
      ▼
[STEP 2 — Payment Screen]
      │ tap NEXT
      ▼
[STEP 3 — Confirm & Print]
```

---

## 4. Screen-by-Screen Specification

### 4.1 Shop Dashboard  *(exists — needs enhancement)*

**Current:** Shows Category, Credit Limit, Discount %, Outstanding, Open Invoices, Next Visit  
**Client wants to add:**

| Field | Example | Source |
|---|---|---|
| Credit tier name | `Silver` | `customer_categories.name` |
| Available credit limit | `ACL Rs 8,999` | credit limit − outstanding |
| Overdue invoices | `Overdue: 14 (Rs 2,000.00)` | invoices past due_date |
| Pending cheques | `Cheques: Rs 2,000.00 (5 / 2.26)` | PDC records |
| Days since last visit | `Previous Visit: 13 Days` | last invoice date |

Then the **8 action tiles** (already built):

| Tile | Action |
|---|---|
| Pre-Sales Order | → Sales Reference draft (existing flow) |
| Sales Invoice | → **NEW 3-step wizard** (currently broken) |
| Return Invoice | → **NEW return wizard** (currently goes to `/returns/new`) |
| Asset Eye | Coming soon modal |
| Lost Call | Modal (built — stub) |
| Previous Transactions | Modal with last invoices |
| Previous Old Transactions | Same modal |
| Image Upload | Coming soon modal |

---

### 4.2 STEP 1 — Product Selection  *(does not exist)*

**Route:** `/rep/routes/:routeId/shops/:shopId/invoice`

**Header bar (sticky):**
```
← [Shop Name]                                    [🔍] [+]
This Bill: Rs 2,540.00        Available: Rs 550 (91%)
```

**Category filter tabs (horizontal scroll):**
```
[ All ]  [ SPICES ]  [ FLOUR-(FINISHED) ]  [ SOYA ]  [ SALT ]  [ PAP ]  …
```
These are the product categories from the database.

**Product card (one per product row):**
```
┌─────────────────────────────────────────────────────┐
│ Turmeric 25g 40*1 - MRP-130                         │
│ PFGC004001        STK 518.0           Rs. 116.00    │
│ cs: [  0  ]   pcs: [ 0.0 ]                          │
└─────────────────────────────────────────────────────┘
```

**Field mapping:**
| Label | Source | Notes |
|---|---|---|
| Product name + MRP | `products.name` + `products.mrp` | e.g. "Turmeric 25g 40\*1 - MRP-130" |
| SKU | `products.sku` | e.g. PFGC004001 |
| STK | rep's `stock_batches` (store_type='rep', salesperson_id) | live rep stock |
| Billing price (red) | `products.default_selling_price` after category discount % | MRP − (MRP × discount%) |
| cs | cases — integer input | cases × case_size = pieces |
| pcs | individual pieces — decimal input | added on top of cases |

**Quantity formula:**
```
total_qty = (cs × case_size) + pcs
line_total = total_qty × billing_price
```

**Running total** updates live as rep types quantities.

**Bottom NEXT button** → goes to Step 2 (disabled if no items selected).

---

### 4.3 STEP 2 — Payment Screen  *(does not exist)*

**Route:** `/rep/routes/:routeId/shops/:shopId/invoice/payment`

**Header:**
```
Previous: Rs 8,000.00     This Bill: Rs 3,000.00
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  Rs 11,000  [97%]
```
Progress bar shows (outstanding + this bill) / credit limit.

**Payment mode sections:**

```
Cash:   Rs. [ _____________________ ]

┌─ Cheque ──────────────────────────────────┐
│ Cheque Rs. [ _________ ]                  │
│ Bank   [ _________ ]                      │
│ Date   [ dd/mm/yyyy  ]                    │
└───────────────────────────────────────────┘

┌─ Sales Returns ────────────────────────── ┐
│ Rs. 650.00   (auto-pulled from credit notes)│
└───────────────────────────────────────────┘

Last Invoice Date:  [ dd/mm/yyyy ]
```

**Outstanding Invoices list (last 5):**
```
🚚 Ruupasingha Stores   Rep036/SIN/2299   2025-08-16
   TOT: 710.00  PAID: 0.00               OTS: 710.00
```

**Top 10 Purchased Products** (history for this shop)

**NEXT button** → Step 3

---

### 4.4 STEP 3 — Confirm & Print  *(does not exist)*

**Route:** `/rep/routes/:routeId/shops/:shopId/invoice/confirm`

**Invoice preview:**
```
Inv No: INV-2026-00001     Date: 06/05/2026  10:47
Shop:   Ruupasingha Stores
Address: 37/1, Deekirimadawala, Arangala
Rep:    Thejana J.

─── Items Billing ──────────────────────────────
  Turmeric 25g 40*1    2cs × Rs.116   Rs.  232.00
  Chilli Powder 50g    1cs × Rs. 67   Rs.   67.00
─── Net Total ──────────────────────────────────
                                       Rs.  299.00

─── Deductions ─────────────────────────────────
  Cash                               Rs. 10,000.00
  Cheque #134567                     Rs.  1,000.00
  CR Note 1233                       Rs.  1,000.00
  Return Note                        Rs.      0.00

─── Settlement ─────────────────────────────────
  Prev Inv INV-2026-00001 (Rs 1,111) Rs.  6,666.00
  Prev Inv INV-2026-00002 (Rs 333)   Rs.      0.00
  This Bill (Rs 1,500)               Rs.      0.00

  Total Outstanding:                 Rs.  1,833.00

Next Visit: 03/05/2026
Message:  ___________________________

                          Thank You
```

**Buttons:**
```
[ Go Back To Edit ]     [ Confirm ]     [ OK to Print ]
   (yellow)               (green)         (on confirm)
```

**On Confirm:**
- Submits Sales Reference → creates Invoice in backend (existing API)
- Applies any credit note settlements
- Shows receipt → browser print / PDF

---

### 4.5 Sales Return Wizard  *(needs its own flow)*

Same product search UI as Step 1 but:
- Shows "Return Value: Rs 235.00" running total
- If rep has an open/partial invoice for this shop today → return is settled against that bill
- If no invoice today → creates a **Debit Note** (credit applied to account)

```
Return Value: Rs 235.00

[Product list — same UI as invoicing]

Logic:
  IF active bill exists for shop today:
      return settles against that bill (reduces balance_due)
  ELSE:
      creates credit note on customer account
```

---

## 5. Data / Backend Gaps

### 5.1 Products — `case_size` field  *(migration needed)*

Products currently have no case size. The client's reference shows "40\*1" in product names,
meaning 40 pieces per case.

```sql
-- Migration needed
ALTER TABLE products ADD COLUMN case_size INTEGER NOT NULL DEFAULT 1;
```

Frontend: add `case_size` field to the product create/edit form (Warehouse/Admin only).

**Quantity conversion at invoice time:**
```
total_qty = (cs_entered × case_size) + pcs_entered
```
This total_qty is what gets sent to the existing `salesReferences` API — no other backend change needed.

### 5.2 Shop Dashboard — Extra Info Queries

The enhanced shop header needs these from the existing API:

| Data | How to get it |
|---|---|
| Credit tier name | `shop → customer → customer_category.name` (already in shop API) |
| Available credit | `getAvailableCredit()` service already exists |
| Overdue count + amount | query `customer_invoices` where `due_date < today AND status IN ('open','partial')` |
| Cheques pending | query `customer_pdcs` where `status = 'pending'` |
| Days since last visit | query `MAX(invoice_date)` for this shop |

All of this can be added as a new endpoint: `GET /api/shops/:id/dashboard-summary`

### 5.3 Payment Screen — Credit Note Auto-Pull

When the rep is on the Payment screen, the system should auto-fetch any available
credit notes for this customer and show them as a deduction option.

Existing: `creditNoteSettlement.service.js` — already handles this logic.

---

## 6. Build Phases

### Phase 1 — Core Invoicing Wizard  *(highest priority)*

| # | Task | Files |
|---|---|---|
| 1 | Migration: add `case_size` to products | `backend/src/migrations/021_product_case_size.sql` |
| 2 | Add `case_size` field to Product create/edit UI | `frontend/src/pages/Products.jsx` |
| 3 | New page: Product Selection (Step 1) | `frontend/src/pages/RepInvoiceProducts.jsx` |
| 4 | New page: Payment Screen (Step 2) | `frontend/src/pages/RepInvoicePayment.jsx` |
| 5 | New page: Confirm & Print (Step 3) | `frontend/src/pages/RepInvoiceConfirm.jsx` |
| 6 | New API: `GET /api/shops/:id/dashboard-summary` | `backend/src/controllers/shops.controller.js` |
| 7 | Fix "Sales Invoice" action in `RepShopActions` | `frontend/src/pages/RepShopActions.jsx` |
| 8 | Add routes for new wizard pages | `frontend/src/App.jsx` |

### Phase 2 — Shop Dashboard Enhancement  *(quick wins)*

| # | Task |
|---|---|
| 9 | Add credit tier name + ACL to shop info card |
| 10 | Add overdue count + amount to shop info card |
| 11 | Add "Previous Visit: X Days" to shop info card |
| 12 | Add cheques pending summary |

### Phase 3 — Return Invoice Wizard  *(after core is done)*

| # | Task |
|---|---|
| 13 | Build return product selection (reuse Step 1 UI) |
| 14 | Wire return against current bill OR credit note logic |
| 15 | Fix "Return Invoice" action in `RepShopActions` |

### Phase 4 — Polish  *(later)*

| # | Task |
|---|---|
| 16 | Lost Call — persist to DB (currently just shows toast) |
| 17 | Top 10 Purchased Products (history) on payment screen |
| 18 | Pre-Sales Order → Sales Reference flow verification |

---

## 7. Key Design Decisions

### Decision 1 — cs/pcs (Cases + Pieces)
- **Option A (recommended):** Add `case_size` to products table (1 migration). Rep enters cases + pieces → system converts to total qty → sends to existing API unchanged.
- **Option B:** Skip cases/pieces for now, use single qty field. Faster but client explicitly showed this in reference images.

### Decision 2 — Invoice Wizard Routes
The wizard lives under the rep field path:
```
/rep/routes/:routeId/shops/:shopId/invoice            ← Step 1 (products)
/rep/routes/:routeId/shops/:shopId/invoice/payment    ← Step 2 (payment)
/rep/routes/:routeId/shops/:shopId/invoice/confirm    ← Step 3 (confirm + print)
```
State is passed between steps via React Router `state` or a context — **not** saved to DB until Step 3 Confirm.

### Decision 3 — Pre-Sales vs Sales Invoice
| | Pre-Sales Order | Sales Invoice |
|---|---|---|
| Backend | Creates Sales Reference (draft) | Same wizard → submits Reference → auto-creates Invoice |
| Stock deduction | No | Yes (on submit) |
| Billing | No invoice yet | Invoice generated immediately |

Both use the same product selection UI in Step 1, but Sales Invoice goes all the way to Step 3.

---

## 8. Quick Reference — Relevant Existing Files

| File | Purpose |
|---|---|
| `frontend/src/pages/RepShopActions.jsx` | Shop action tiles — fix "Sales Invoice" destination |
| `frontend/src/pages/RepRouteShops.jsx` | Shop list on a route |
| `frontend/src/pages/SalesRepDashboard.jsx` | Rep dashboard (already complete) |
| `frontend/src/pages/SalesReferenceNew.jsx` | Existing sales ref create (desktop flow) |
| `backend/src/services/invoiceGeneration.service.js` | submitSalesReferenceTx — the core invoice engine |
| `backend/src/services/customerCredit.service.js` | getAvailableCredit, getActiveCreditOverride |
| `backend/src/services/creditNoteSettlement.service.js` | Credit note auto-apply logic |
| `backend/src/controllers/shops.controller.js` | Add dashboard-summary endpoint here |
| `backend/src/migrations/` | Next migration: 021_product_case_size.sql |
