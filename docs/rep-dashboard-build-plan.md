# Rep Dashboard — Industrial SFA Build Plan
**Date:** 2026-05-11  
**Scope:** Salesperson (sales_rep / agent) experience upgrade  
**Rule:** Routes, Shops, Invoice wizard, Cash Collect, Return, Pre-Order pages are COMPLETE — do NOT modify them.

---

## What Gets Built

### 1. Backend — `GET /rep/dashboard`
New endpoint in `/backend/src/routes/rep.js`  
Controller function `getRepDashboard` in `/backend/src/controllers/repInvoice.controller.js`  
Returns one payload:
- `todayShops[]` — shops in rep's routes where next_visit_date <= today (overdue + today)
- `todayInvoices[]` — invoices created today via this rep's shops
- `todayCollections` — { totalCash, totalCheque, invoiceCount }
- `vanStock` — { productCount, totalValue } from rep stock batches
- `pendingPreOrders` — count of open/draft sales references for this rep
- `targetSales` — (from system_settings if set, else null)

### 2. Backend — `GET /rep/eod` (End of Day)
New endpoint returning full day summary:
- All invoices today with line items
- All collections today
- Lost calls today
- Returns submitted today
- Shop visit count vs planned count

### 3. Frontend — `RepDashboard.jsx` (NEW)
Path: `/rep/dashboard`  
Rep-specific home screen. Does NOT use Layout sidebar — uses a lightweight top bar.  
Sections:
- **Hero banner** — greeting, date (Sri Lanka), today's target progress bar
- **Today's Journey** — shops due today, overdue chips, quick "Start Visit" button
- **Today's Numbers** — invoices made, Rs. collected, van stock items
- **Quick Actions** — My Routes, End of Day, My Stock
- **Pending Pre-Orders** — count badge linking to relevant shop

### 4. Frontend — `RepMyStock.jsx` (NEW)
Path: `/rep/my-stock`  
Shows only the logged-in rep's own `store_type='rep'` stock batches.  
Reuses existing `GET /stock/batches?storeType=rep` (backend scopes to logged-in rep via JWT).  
No create/edit/delete — read-only.  
Grouped by product, shows qty available + expiry warning.

### 5. Frontend — `RepEndOfDay.jsx` (NEW)
Path: `/rep/end-of-day`  
End-of-day summary for the rep.  
Shows: route completed %, invoices created, Rs. invoiced, Rs. collected (cash + cheque), returns submitted, lost calls.  
Print button generates a clean daily summary.

### 6. Frontend — `Layout.jsx` (MODIFY — sidebar only)
Add a `isRep` flag (`role === 'sales_rep' || role === 'agent'`).  
When `isRep`:
- **Show:** My Dashboard, My Routes, Invoices, My Stock, End of Day
- **Hide:** Everything else (no permission error pages possible)
When not `isRep` — sidebar unchanged.

### 7. Frontend — `App.jsx` (MODIFY — routes only)
- Add `<Route path="/rep/dashboard" element={...RepDashboard} />`
- Add `<Route path="/rep/my-stock" element={...RepMyStock} />`
- Add `<Route path="/rep/end-of-day" element={...RepEndOfDay} />`
- Change default redirect: if role is `sales_rep` or `agent`, redirect `/` to `/rep/dashboard` instead of `/dashboard`

---

## File Change Log

| File | Action | Notes |
|------|--------|-------|
| `backend/src/controllers/repInvoice.controller.js` | MODIFY | Add `getRepDashboard`, `getRepEod` |
| `backend/src/routes/rep.js` | MODIFY | Add GET /dashboard, GET /eod |
| `frontend/src/pages/RepDashboard.jsx` | CREATE | Rep home screen |
| `frontend/src/pages/RepMyStock.jsx` | CREATE | Van stock read-only |
| `frontend/src/pages/RepEndOfDay.jsx` | CREATE | EOD daily report |
| `frontend/src/components/Layout.jsx` | MODIFY | Rep sidebar only |
| `frontend/src/App.jsx` | MODIFY | Add routes + redirect |

## Files NOT Touched
- RepRoutes.jsx ❌
- RepRouteShops.jsx ❌
- RepShopActions.jsx ❌
- RepInvoiceProducts.jsx ❌
- RepInvoicePayment.jsx ❌
- RepInvoiceConfirm.jsx ❌
- RepCashCollect.jsx ❌
- RepReturnProducts.jsx ❌
- RepPreOrder.jsx ❌
- RepPreOrderDetail.jsx ❌

---

## Build Order
1. Backend: `getRepDashboard` + `getRepEod` endpoints
2. Frontend: `RepDashboard.jsx`
3. Frontend: `RepMyStock.jsx`
4. Frontend: `RepEndOfDay.jsx`
5. Layout.jsx sidebar fix
6. App.jsx routing fix
7. Build verify
