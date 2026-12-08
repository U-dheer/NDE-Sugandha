# Niolla Distributed Engine (NDE) — Feature List

> **What it is:** An offline-first **distribution ERP + field-sales platform** for a food distribution business (Siyal-foods). It runs the full chain from **procurement → production → inventory → van/field sales → returns → finance & accounts**, and is built so field sales reps can work with **no internet** and sync when they reconnect.

**Stack**

| Layer | Technology |
|---|---|
| Backend API | Node.js 20+, Express 4, PostgreSQL (`pg`) |
| Auth & security | JWT, bcrypt, Helmet, CORS, express-rate-limit, express-validator |
| Docs / files | Puppeteer (PDF), ExcelJS + xlsx (spreadsheets), Sharp (images), Multer (uploads) |
| Notifications | web-push (VAPID), Nodemailer (email) |
| Frontend | React 19, Vite 8, React Router 7, Tailwind 4 |
| Offline / PWA | vite-plugin-pwa (service worker), Dexie (IndexedDB) |
| Maps / GPS | Leaflet, browser Geolocation API |
| Printing | Web Bluetooth + ESC/POS thermal printing |
| Testing | Vitest, Supertest (API), Playwright (E2E) |

---

## Table of contents

1. [Roles & permissions](#1-roles--permissions)
2. [Platform / cross-cutting features](#2-platform--cross-cutting-features)
3. [Authentication & access control](#3-authentication--access-control)
4. [Dashboards & reporting](#4-dashboards--reporting)
5. [Procurement](#5-procurement)
6. [Inventory & stock](#6-inventory--stock)
7. [Production](#7-production)
8. [Customers, categories & shops](#8-customers-categories--shops)
9. [Sales & distribution](#9-sales--distribution)
10. [Sales Rep field app (mobile PWA)](#10-sales-rep-field-app-mobile-pwa)
11. [Returns & credit/debit notes](#11-returns--creditdebit-notes)
12. [Finance & accounts](#12-finance--accounts)
13. [Data import](#13-data-import)
14. [Company branding (white-label)](#14-company-branding-white-label)
15. [System settings & administration](#15-system-settings--administration)

---

## 1. Roles & permissions

Six roles, each with a default module set, plus **per-user permission overrides** and **fine-grained sub-permissions**.

| Role | Scope |
|---|---|
| `super_admin` | Everything, including company branding |
| `admin` | Everything except branding |
| `warehouse` | Procurement, inventory, production, loading/unloading, approvals |
| `accountant` | Finance, receipts, reporting, sales & procurement read |
| `sales_rep` | Field-sales PWA (routes, shops, invoices, returns, collections, handovers) |
| `agent` | Same as sales_rep |

**Permission system features**

- **Module-level permissions** — 40+ modules grouped as Overview, Procurement, Inventory, Production, Sales & Distribution, Finance & Accounts.
- **Sub-permissions (granular controls)**:
  - `opening_stock.approve` — approve opening stock
  - `shops.create` — create new shops only (no edit/delete)
  - `invoices.extra_discount` — apply extra discount on invoices
  - `loading_sheets.approve` — approve loading sheets
  - `unloadings.approve` — approve unloading sheets
  - `stock_transfers.create` / `stock_transfers.approve` — create / approve stock transfer notes (STN)
- **Role default fallback** — permissions fall back to role defaults until per-user permissions load.
- **Per-user permission editor** — grant/revoke individual modules and sub-modules per user.
- **Route guarding** — every page is wrapped in a `ProtectedRoute` that checks permission key + role; reps are auto-redirected to the rep dashboard, others to the admin dashboard.

---

## 2. Platform / cross-cutting features

### Offline-first architecture (the "distributed" engine)
- **Full offline operation** — field reps can browse routes/shops/stock/price list and create invoices, returns, pre-orders, collections, shop creations and unloadings with no connection.
- **On-device database** — Dexie/IndexedDB with per-domain repositories (shops, routes, stock, invoices, returns, pre-orders, cheque blobs, customer categories, GRN, loading sheets, unloadings, meta, etc.).
- **Outbox / sync queue** — mutations are queued locally and pushed in batches (client batches of 10; server caps 20 per request).
- **Push sync** (`POST /api/sync/push`) — replays queued mutations server-side inside DB transactions; supported mutation types: rep invoice, receipts settlement, invoice collect, rep/shop return, sales reference (pre-order), lost call, shop create, unloading create/update, GRN create.
- **Pull / delta sync** (`GET /api/sync/pull`) — incremental `since`-timestamp pull; **role-specific datasets** (warehouse users get a warehouse-specific pull, reps get a rep pull covering price/stock/shop/loading-sheet/unloading/PO changes).
- **Dual-layer idempotency** — HTTP `Idempotency-Key` middleware for online calls, plus `clientMutationId` + `sync_idempotency` table for offline replay; retried actions never double-apply.
- **Temp-ID → server-ID remapping** — offline-created shops/unloadings get temp IDs, reconciled to real server IDs on sync.
- **Conflict/error handling** — structured server error codes (`INSUFFICIENT_STOCK`, `CREDIT_LIMIT_EXCEEDED`, `VALIDATION_ERROR`, `SHOP_NOT_FOUND`, …), per-item applied/rejected results.
- **Sync audit log** (`sync_audit_log`) — records each mutation, device, success/failure, error code, duration.
- **Resilient queue management** — retry-all-failed, repair interrupted items, pending/failed badge counts, per-device sync state subscription, live "syncing" indicator.
- **Separate blob upload pipeline** — cheque photos are uploaded as multipart before the JSON sync push, then their stored path is patched into dependent queued mutations.
- **Device identity** — stable per-device UUID used for sync and rate-limit exemption.

### PWA & installability
- Installable Progressive Web App (service worker, offline caching, install prompt button).
- Dynamic PWA manifest and icons served from branding (per-company).
- Offline banner + offline empty-states throughout the UI.

### Notifications
- **Web push** (VAPID) — subscribe/unsubscribe, public-key endpoint, push status.
- **Scheduled reminder push** — background scheduler sends reminder notifications.
- **In-app notification center** — list, unread count, mark-read, mark-all-read, notification bell.
- **Email** — invoice email delivery via Nodemailer.

### Printing & documents
- **Bluetooth thermal printing** (Web Bluetooth + ESC/POS) — print invoices/receipts from a mobile device.
- **Printer setup** page — pair/select printer, test print.
- **PDF generation** (Puppeteer) — invoices, receipts, RTS, aging reports.
- **Excel export** (ExcelJS/xlsx) — loading sheets, unloadings, stock balance/aging/low-stock, reports.

### Security & operations
- JWT auth with access + refresh tokens, rate-limited login/refresh.
- Per-user rate limiting (300 req/min; `/auth`, `/health`, `/branding`, `/sync` exempt for offline worker).
- Helmet security headers, CORS, reverse-proxy (`trust proxy`) support for Coolify/nginx.
- Slow-request (>3s) and 5xx detector with DB pool diagnostics.
- Request logging (morgan), global error handler, 404 handler.
- Health endpoints (`/health/live`, `/health`) for liveness/readiness checks.
- Background schedulers: stock-alert scheduler and reminder scheduler start with the server.
- DB tooling scripts: migrate, seed, reset-db, branding check.

### UX foundation
- Light/dark theme (ThemeContext), toast notifications, confirm dialogs.
- Lock screen, responsive layout, rep-specific bottom navigation.
- Table pagination, activity feeds, KPI cards, sparklines, health gauges, region map.

---

## 3. Authentication & access control

- **Login / logout** with JWT.
- **Token refresh** (rate-limited).
- **Current-user** endpoint (`/auth/me`).
- **Lock screen** — quick re-lock without full logout.
- **Offline auth store** — cached credentials/session so reps can re-open the app offline.
- **User management** (admin/super_admin):
  - List users, get user, create user, update user, deactivate/delete user.
  - List available roles.
  - Get/set per-user permissions.
  - Reset password / manage user credentials.

---

## 4. Dashboards & reporting

**Role-specific dashboards**
- **Admin dashboard** — company-wide KPIs, sales trends, ops load, health gauge, region map, activity feed, targets.
- **Accountant dashboard**.
- **Warehouse dashboard**.
- **Finance dashboard**.
- **Sales Rep dashboard** — rep's own daily summary.
- **Dashboard summary** endpoint + invoice-cancellation and pre-order-cancellation feeds.

**Reporting suite** (`/reports`, role-gated)
- **Sales reports** — shop-wise, route-wise, category-wise.
- **Receivables aging** — rep-wise, route-wise, shop-wise (buckets: 0–14, 15–28, 29–45, 46+), export JSON/PDF/XLSX.
- **Physical/warehouse reports** — loadings-to-rep, loading matrix, unloadings, daily sales, stock balance, sales returns, STN transfer matrix.
- **Admin rep report** — view any rep's daily report.
- **Admin rep visits** — geo-tagged visit tracking across reps (with track map).
- **Rep monthly summary** (admin mode + rep mode).
- **Multi-format export** — JSON, PDF, Excel.

---

## 5. Procurement

- **Suppliers** — list, view, create, update, activate/deactivate, delete.
- **Products** — list, view, create, update, price update, bulk price update, activate/deactivate, delete.
- **Product categories** — list, create, update, delete.
- **Purchase orders (PO)** — list, view, create, update, delete, status changes (approve/receive/cancel).
- **Goods Received Notes (GRN)** — list, view, create (offline-capable via sync), view GRN stock batches, edit; feeds FIFO stock batches.
- **Return to Supplier (RTS)** — list, view, create, update status, print (PDF).

---

## 6. Inventory & stock

- **Stock batches** — FIFO batch-tracked inventory (batch no, cost price, expiry date, quantities).
- **Inventory / stock view** — current on-hand by product/batch (all roles incl. rep "my stock").
- **Stock adjustments** — create adjustments (increase/decrease), delete, with reasons.
- **Opening stock documents** — create, edit, submit, approve, print; document-based opening-balance workflow.
- **Stock transfers (STN)** — create, list, view, approve, cancel (production ↔ warehouse movements); granular create/approve permissions.
- **Stock alerts**:
  - Low-stock alerts.
  - Expiry alerts.
  - Background stock-alert scheduler.
- **Stock reports** — balance, aging, low-stock; each exportable to Excel.

---

## 7. Production

- **Bill of Materials (BOM)** — define finished-product recipes (list by finished product, create).
- **Production orders** — list, view, create, update status.
- **Material Issue Notes (MIN)** — list, view, create, update; issue raw materials to production.
- **Stock transfers** — move produced goods to distribution stock (see Inventory).

---

## 8. Customers, categories & shops

### Customer categories
- List, view, create, update, delete.
- Category-level credit limits and default discounts.

### Customers
- List, view (detail page), create, update.
- **Credit summary** per customer.
- **Customer activity** log.
- Credit limits, PDC (post-dated cheque) tracking, statements.

### Credit settings
- View and edit global credit settings (admin/accountant).

### Shops (retail outlets)
- **List / search / filter** (by route, active status, pending visit).
- **Shop detail** — profile, credit, outstanding, invoices, summary.
- **Create shop** — name, owner, phone, WhatsApp, email, category, credit limit, max discount, route, next-visit date, address.
- **Edit / delete shop** (admin/warehouse).
- **Shop location capture** (see rep flow below): latitude/longitude, plus **Google Maps link parsing** (`/shops/parse-location`) to extract coordinates from a pasted Maps URL.
- **Geofence radius** per shop for GPS-verified visits.
- **Pending visits** list (admin/warehouse/accountant).
- **Dashboard summary** per shop — billing-month total, overdue count/amount, pending cheques, days since last visit, next visit.
- **Shop messages / reminders** — office posts reminder messages that surface to the rep on the shop screen (list, create, delete).
- **Lost-call recording** — log a visit with no sale (offline-capable).
- **Geo-tagged visit log** per shop (accountability for owners/admins).

### Salespersons / sales routes
- **Salespersons** — list, create, update; salesperson profile pages.
- **Sales routes** — list, create, update, delete; region grouping.

---

## 9. Sales & distribution

### Loading sheets (van loading)
- List, view, create, edit, approve, cancel, delete.
- Marketing-stock loading.
- Export to Excel.
- Feeds rep van stock.

### Unloadings (van return / reconciliation)
- List, view, create (offline-capable via sync), edit items, approve, cancel.
- Rep-wise report export (Excel), per-unloading export (Excel).
- **Sales-return unloadings** — dedicated flow for returned goods coming back to the warehouse (list, view, create, edit, approve/cancel).

### Sales references (pre-orders)
- List, view, create, edit, confirm/convert, cancel.
- Order-management console.
- Draft pre-orders that convert into invoices.

### Invoices
- List, view (detail), create.
- **Cancel invoice** (admin) with audit trail.
- **Edit invoice** (limited fields).
- **PDF** generation and **email** delivery.
- Extra-discount permission gating.
- Custom bill numbers.

---

## 10. Sales Rep field app (mobile PWA)

The rep app is a dedicated mobile-first, offline-first flow. Features and their sub-features:

### Rep home & utilities
- **Rep dashboard** — daily summary (sales, collections, visits) for the logged-in rep.
- **Sync status** page — pending/failed queue counts, retry, live sync state.
- **My stock** — van stock levels per product.
- **Price list** — current product prices.
- **End-of-day (EOD)** — full daily report before handover.
- **Monthly summary** — rep's month-to-date performance.
- **Visits log** — the rep's own geo-tagged visit history.
- **Reports** — rep-facing reports.
- **Printer setup** — pair Bluetooth thermal printer, test print.
- **Reminders** — personal reminders (create, edit, mark done, delete, dated).
- **Notes** — personal / to-admin / shop-linked notes (create, list, delete).

### Route → shop navigation
- **My routes** — list of assigned routes.
- **Route shops** — shops on a route, with visit/pending indicators.
- **Shop actions hub** — per-shop command center (all sub-features below).

### Shop location add (full sub-feature breakdown)
On **Create Shop** (`/rep/routes/:routeId/shops/new`):
- **Capture My Location (GPS)** — one-tap high-accuracy geolocation; shows captured lat/lng, tap-to-update.
- **Paste Google Maps link** — extract coordinates from a Maps URL via server-side `parse-location`.
- **Address free-text** field.
- **Category** — locked to admin-set default (e.g. Silver) for reps.
- **Route** — auto-bound (read-only) from the current route.
- Owner / phone / **WhatsApp** / email fields.
- **Works offline** — queues a `rep_shop_create` mutation with a temp ID; badge shows queued/syncing/failed; temp ID is remapped to the real shop ID after sync.
- Offline category fallback — derives category options from cached shops when the category API isn't reachable.

### GPS visit attendance (per shop)
- **Check-in / check-out** with GPS capture (lat/lng/accuracy).
- **Geofence verification** — flags whether the rep is within the shop's geofence radius; distance-from-shop shown.
- **Live geofence tracking** — continuous position watch; **auto check-in** when the rep enters the geofence ("Arrived at shop").
- **Geofence map** (Leaflet) — shows shop pin, radius circle, and the rep's live position.
- **Visit history** — recent visits with times, duration, and map pins ("view pin").

### Shop info card (context at a glance)
- Category, credit limit, discount %.
- Outstanding balance, available credit limit (ACL), ACL %.
- Open invoices count, overdue count/amount, last-visit days, pending cheques, next-visit date.
- Address with "Open Maps" link.
- Office reminder banner (shop messages).

### Sales & billing actions (per shop)
- **Pre-sales / pre-orders** — take an order (draft), manage this shop's pre-orders, confirm/convert to invoice; reminder bell when open pre-orders exist.
- **Sales invoice** — full flow:
  - Product picker with rep stock levels.
  - Line-level extra discount (permission-gated) + invoice-level additional discount.
  - **Payment flow**: cash, cheque (with photo), return-in-lieu; change vs. advance disposition.
  - **Cheque capture** — photo upload (≤2 MB), cheque no/bank/date; stored and linked.
  - Settle existing open invoices in the same transaction (`settleInvoiceIds`).
  - Custom bill number, pre-order flag, next-visit date.
  - Confirm screen + reprint.
  - Credit-limit and stock (FIFO) enforcement with clear error codes.
- **Returns** — shop return by MRP × tier (see Returns section); reminder bell when returns await office review.
- **Receipts / collection** — collect cash or cheque against open invoices without a new sale (`receipts-settlement`); allocate across invoices; change/advance disposition.

### Visit & documentation
- **Lost call** — mark a no-sale visit with optional reason (offline-capable, queued).
- **Asset Eye** — company-asset tracking at the shop (roadmap placeholder in UI).
- **Image upload** — visit photos (roadmap placeholder in UI).

### History
- **Previous transactions** — this shop's invoices (with status + amounts, deep-link to invoice).
- **Previous old transactions** — older transaction history.

### Cash handling (rep side)
- **Handover** — preview and submit end-of-day cash handover to finance; reset handover.
- **Cash advances** — view rep cash advances/float.

---

## 11. Returns & credit/debit notes

- **Customer returns** — list, view, create, edit, approve, cancel, delete.
- **Rep/shop POS returns** — catalog by shop, create (offline-capable), view, approve, reject, delete; generates credit notes.
- **Credit notes** — auto-created from returns; settlement against invoices/advances.
- **Debit notes** — list, create, approve, cancel.
- **Return cheques** & **return settlements** (finance side) — handle bounced cheques and settle returns.
- **Rep returns history** — the rep's submitted returns and their office-review status.

---

## 12. Finance & accounts

### Cash handovers
- Rep: preview, list, submit, reset own handovers.
- Finance: list all handovers, collection breakdown, view detail, approve, adjust, record deposit.

### Cash advances / float
- Float settings (list, update).
- Cash advances (list, create, adjust, settle).
- Rep view of own advances.

### Cheque management
- **Cheque register** — track received cheques and lifecycle.
- **Return cheques** — bounced-cheque handling.
- Cheque images captured in the field, stored and linked.

### Banking
- **Bank accounts** — list, create, update.
- **Bank deposits** — record deposits.
- **Banking schedule** — plan/track banking.

### Reconciliation
- **Finance reconciliation** — reconcile collections, deposits, cheques.
- **Return settlements** — settle returns/credit notes.

### Receipts (admin/accountant)
- Create receipts, list, view, receipt PDF, shop context lookup, adjust receipts, apply/allocate payments.

### Distribution expenses
- List, create, edit, approve — day-to-day distribution/route expenses (admin, accountant, sales_rep, agent).

### Finance dashboard
- Collections, outstanding, cheque status, deposit tracking KPIs.

---

## 13. Data import

- **Excel/CSV import** (admin) for:
  - Customers.
  - Customer categories.
  - Historical invoices (opening balances / migration).
- **Column mapping templates** — create, list, delete reusable mappings.
- **Import logs** — list, view, download error CSV per import run.
- Validation and error reporting per row.

---

## 14. Company branding (white-label)

(`super_admin` only)
- Configure company name, logo, favicon, colors.
- Dynamic **PWA manifest** and **PWA icons** per company.
- Serve logo/favicon endpoints.
- Branding is pulled by clients (including offline cache) so documents and the app shell are white-labeled.
- Branding-check script to validate branding assets.

---

## 15. System settings & administration

- **System settings** — global configuration (get, patch sections).
- **Credit settings** — global credit rules.
- **User & permission administration** (see Auth).
- **Database scripts** — migrate, seed, reset, branding check.
- **Migrations** — versioned SQL migrations (e.g. `019_user_permissions.sql`).
- **Health & monitoring** — liveness/readiness endpoints, slow-request & 5xx logging with pool stats.

---

### Notes
- This document is generated from the current codebase (backend routes + controllers, frontend pages/routes, permissions registry, and the offline sync layer). Items marked "roadmap placeholder" (Asset Eye, visit photo upload) have UI entry points but are noted in-app as coming in a future update.
</content>
