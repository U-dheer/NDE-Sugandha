# Vdrex Lanka ERP — Offline-First & Sync Master Plan

**Project:** Siyal Foods / Vdrex Lanka ERP  
**Prepared for:** NIOLLA Technology Solutions  
**Document version:** 1.1  
**Date:** 2026-05-29  
**Status:** Planning — not implemented  

---

## Table of contents

1. [Executive summary](#1-executive-summary)  
2. [Direct answers](#2-direct-answers)  
3. [Current system baseline](#3-current-system-baseline)  
4. [Goals, non-goals, and success criteria](#4-goals-non-goals-and-success-criteria)  
5. [Feasibility and constraints](#5-feasibility-and-constraints)  
6. [Offline capability levels](#6-offline-capability-levels)  
7. [Recommended strategy (phased)](#7-recommended-strategy-phased)  
8. [Target architecture](#8-target-architecture)  
9. [Local data & sync design](#9-local-data--sync-design)  
10. [Conflict resolution & business rules](#10-conflict-resolution--business-rules)  
11. [Authentication offline](#11-authentication-offline)  
12. [Module-by-module matrix](#12-module-by-module-matrix)  
13. [API specification (new & changed)](#13-api-specification-new--changed)  
14. [Frontend implementation plan](#14-frontend-implementation-plan)  
15. [Backend implementation plan](#15-backend-implementation-plan)  
16. [Database & migrations](#16-database--migrations)  
17. [Security & compliance](#17-security--compliance)  
18. [Testing strategy](#18-testing-strategy)  
19. [UAT & rollout](#19-uat--rollout)  
20. [Effort, timeline, and team](#20-effort-timeline-and-team)  
21. [Risks and mitigations](#21-risks-and-mitigations)  
22. [Alternatives considered](#22-alternatives-considered)  
23. [VPS / hosting note](#23-vps--hosting-note)  
24. [Appendix A — File inventory](#appendix-a--file-inventory)  
25. [Appendix B — Glossary](#appendix-b--glossary)  
26. [Appendix C — Decision log template](#appendix-c--decision-log-template)  

---

## 1. Executive summary

**Yes, offline operation with automatic sync when the internet returns is possible** for this ERP — but it is **not** a configuration change. It requires a dedicated **offline-first architecture**: local storage on the device, a **sync queue**, new **backend sync APIs**, and explicit **conflict rules** (especially for stock and invoices).

This document is the **full implementation plan**. It does **not** mean the whole ERP (70+ pages, warehouse, production, imports, reports) should go offline in phase 1. The recommended approach is **phased**: start with **sales rep field workflows** (highest business value, worst connectivity), then expand if needed.

| Question | Answer |
|----------|--------|
| Is it possible? | **Yes** |
| Works today without code changes? | **No** — app is online-only |
| Can we sync *everything* with zero conflicts? | **No** — multi-user stock/invoices need business rules |
| Recommended first scope | Rep: routes, shops, pre-orders, invoices, cash collect, returns, lost call |
| Rough effort (Phase 1–3) | **8–16+ developer-weeks** depending on scope and team size |

---

## 2. Direct answers

### 2.1 What the user asked for

> Make the whole site work offline; when internet connects again, go back online and sync everything.

**Technically possible in parts:**

| Layer | Offline today | After full program |
|-------|---------------|-------------------|
| Open login / app shell | ❌ | ✅ (PWA cache) |
| Browse last-synced data | ❌ | ✅ (read cache) |
| Create invoices / orders offline | ❌ | ✅ (queued writes) |
| Warehouse GRN / production offline | ❌ | ⚠️ Phase 4+ or never |
| Reports / Excel import offline | ❌ | ❌ Stay online-only |
| Perfect automatic merge of all conflicts | ❌ | ⚠️ Rules + admin UI for exceptions |

### 2.2 What “sync everything” really means

“Everything” must be defined as **entity types** and **operations**, not “every screen.” Example:

- **Sync:** rep invoice created offline → becomes real `invoices` row + FIFO deduction on server  
- **Do not sync offline:** bulk product import, admin user management, live dashboard aggregations  

---

## 3. Current system baseline

### 3.1 Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19, Vite 8, React Router 7, Axios, Tailwind |
| Backend | Node.js, Express, PostgreSQL |
| Auth | JWT access + refresh (`sessionStorage`) |
| Deployment | Docker, `docker-compose.prod.yml`, Coolify/Traefik, domain e.g. `vertexerp.niolla.tech` |
| API pattern | REST `/api/*`, ~30 route modules |

### 3.2 How data flows today

```
Browser (React)
    → axios baseURL '/api'
    → nginx / Traefik
    → Express API
    → PostgreSQL (single source of truth)
```

- **No** Service Worker / Workbox  
- **No** IndexedDB / Dexie / SQLite in browser  
- **No** sync queue or idempotency keys on writes  
- Rep invoice wizard uses **`sessionStorage` drafts** only (lost on tab close; not true offline persistence)

### 3.3 Critical server-side logic (must stay authoritative)

These **cannot** be faithfully reproduced only on the client:

| Domain | Server responsibility |
|--------|----------------------|
| Stock FIFO | `stockFifo.service.js` — batch selection, `FOR UPDATE`, deductions |
| Invoice numbering | Sequences in DB (`invoice_number_sequences`) |
| Credit limits | Shop outstanding vs category limits |
| Role permissions | `authenticate` + `authorize` middleware |
| Cheque images | Multer upload to server disk (`/api/uploads`) |
| Concurrent edits | Two users editing same loading sheet |

**Rule:** Offline client **proposes** changes; server **validates and commits** (or rejects with reason).

### 3.4 Scale of the app

- **~76** frontend pages under `frontend/src/pages/`  
- **~30** backend route modules  
- **37+** SQL migrations (stock, GRN, production, rep POS, etc.)

---

## 4. Goals, non-goals, and success criteria

### 4.1 Goals

| ID | Goal |
|----|------|
| G1 | Rep can complete a **shop visit** (invoice / pre-order / return / lost call) with **no internet** for up to **24 hours** |
| G2 | App shows clear **offline / online / syncing** status |
| G3 | Queued actions **auto-sync** when connectivity returns (with retry/backoff) |
| G4 | User sees **success, partial success, or conflict** per queued item — never silent data loss |
| G5 | Stock conflicts detected at sync time with **actionable messages** (reduce qty, admin review, etc.) |
| G6 | PWA installable on **Android phone** (primary rep device) |

### 4.2 Non-goals (explicit)

| ID | Non-goal |
|----|----------|
| NG1 | Full offline clone of PostgreSQL on every device |
| NG2 | Offline bulk Excel import |
| NG3 | Offline real-time multi-user collaboration |
| NG4 | Guaranteed sync of admin warehouse operations in v1 |
| NG5 | Replacing server as source of truth |

### 4.3 Success criteria (measurable)

| Metric | Target (Phase 2 complete) |
|--------|---------------------------|
| Rep invoice success rate offline | ≥ 95% of queued invoices sync without manual fix |
| Data loss | **0** accepted queued items lost without audit log entry |
| Sync latency after reconnect | Median &lt; 30s for ≤ 20 queued operations |
| False “in stock” offline sales | &lt; 2% requiring rep correction at sync (tunable via pessimistic local stock) |
| App shell load offline | &lt; 3s on mid-range Android |

---

## 5. Feasibility and constraints

### 5.1 Why it is feasible

- Rep flows are **self-contained** (`/api/rep/*`, shops, products with rep stock).  
- Draft pattern already exists in `sessionStorage` for invoice wizard — can upgrade to IndexedDB.  
- REST API can be extended with **batch sync** endpoints without rewriting entire backend.

### 5.2 Why “whole ERP offline” is hard

| Challenge | Impact |
|-----------|--------|
| FIFO stock | Offline qty is **estimate** until server confirms |
| Multi-user | Warehouse + rep both moving stock → conflicts |
| JWT expiry | Long offline periods need refresh strategy |
| File uploads | Cheque photos need blob queue + upload retry |
| 76 pages | Impossible to retrofit equally — prioritize |
| Reports | Need live aggregates — stay online |

### 5.3 Device & browser assumptions

| Assumption | Notes |
|------------|-------|
| Primary device | Android Chrome (PWA) |
| Storage quota | IndexedDB typically 50MB+; plan for reference data + queue |
| HTTPS required | Service workers need secure context in production |
| Single rep per device | Simplifies local DB scoping |

---

## 6. Offline capability levels

Use this ladder to set expectations with stakeholders.

| Level | Name | User experience | Effort |
|-------|------|-----------------|--------|
| L0 | Online-only | Current state | — |
| L1 | **Installable PWA** | App icon, cached static assets; API still fails offline | Low |
| L2 | **Read offline** | Last-synced routes, shops, products, rep stock visible | Medium |
| L3 | **Write queue** | Create invoices/pre-orders offline; sync later | High |
| L4 | **Bi-directional sync** | Server pushes updates (price changes, stock adjustments) while online | Very high |
| L5 | **Full ERP offline** | Warehouse, GRN, production, admin — all modules | Extreme |

**Recommendation:** Deliver **L1 → L2 → L3** for rep module first; evaluate L4/L5 only if business requires.

---

## 7. Recommended strategy (phased)

### Phase 0 — Discovery & decisions (1 week)

- [ ] Sign off scope: rep-only vs warehouse tablet vs full ERP  
- [ ] Choose local DB library (see §8.3)  
- [ ] Define conflict policy per entity (§10)  
- [ ] Legal/compliance: customer data on device encryption expectations  

### Phase 1 — PWA foundation (1–2 weeks)

**Deliverables:**

- [ ] `vite-plugin-pwa` (or Workbox) — cache app shell + fonts  
- [ ] `manifest.webmanifest` — name, icons, `display: standalone`  
- [ ] PWA icon assets — minimum 192×192 and 512×512 PNG (required for Android installability)  
- [ ] Global `ConnectivityProvider` — `navigator.onLine` + heartbeat to `/api/health`  
- [ ] UI banner: Offline / Online / Syncing (with queue count)  
- [ ] **Migrate tokens from `sessionStorage` → IndexedDB** — required before Phase 2; tab close must not lose the session  
- [ ] **Guard `api.js` 401 redirect with `navigator.onLine`** — current code does `window.location.href = '/login'` unconditionally; when offline, refresh always fails so reps get kicked to login mid-shift  
- [ ] **Suspend inactivity auto-logout timer when offline** — `AuthContext.jsx` fires `logout()` after 30 min of inactivity, clearing tokens; must be paused or extended (≥ 8h) for rep role while offline  
- [ ] No write queue yet — reps see friendly message on failed API calls  

**Exit criteria:** App opens offline; tokens survive tab close; rep is not logged out by inactivity while offline.

### Phase 2 — Reference data cache (2–3 weeks)

**Deliverables:**

- [ ] IndexedDB schema v1 (Dexie recommended)  
- [ ] On login + periodic refresh (when online): download rep package:
  - Assigned routes & shops  
  - Products + rep stock batches (`GET /api/rep/products`)  
  - Customer categories / credit settings needed for shop card  
  - Product category prices for rep’s shops  
- [ ] Rep pages read from local DB when offline, API when online (transparent repository layer)  
- [ ] `lastSyncedAt` per dataset; stale data warning if &gt; 24h  

**Exit criteria:** Rep can open routes/shops and view stock offline (read-only).

### Phase 3 — Offline write queue & sync (4–6 weeks) ⭐ Core value

**Deliverables:**

- [ ] Outbox pattern: every offline mutation → `sync_queue` row  
- [ ] Backend `POST /api/sync/push` + `GET /api/sync/pull`  
- [ ] Idempotency-Key header per queued operation  
- [ ] Implement offline-capable flows:
  - Pre-sales order (sales reference)  
  - Sales invoice (3-step wizard)  
  - Return (rep shop return)  
  - Lost call  
  - Cash collect / receipt (if not cheque-image-only)  
- [ ] Cheque image: store blob in IndexedDB → upload on sync before invoice commit  
- [ ] Sync status screen: pending / failed / synced / needs attention  
- [ ] Admin view (optional): pending sync items per rep  

**Exit criteria:** Field test — 8h offline day, sync at end, ≥ 95% success.

### Phase 4 — Server → client updates (2–4 weeks)

**Deliverables:**

- [ ] `GET /api/sync/pull?since=cursor` — price changes, stock adjustments, shop credit updates  
- [ ] Version vectors or `updated_at` cursors per entity  
- [ ] Invalidate local cache when server reports breaking changes  

**Exit criteria:** Price change on server appears on device after reconnect without full re-login.

### Phase 5 — Expand scope (optional, per module)

Only if required:

- Warehouse loading sheet **read** offline  
- Unloading capture offline  
- Tablet-based GRN (usually online at dock — lower priority)  

### Phase 6 — Full ERP offline (not recommended initially)

Treat as separate product decision; estimate **6–12+ months** for meaningful coverage.

---

## 8. Target architecture

### 8.1 High-level diagram

```mermaid
flowchart TB
  subgraph device [Rep Phone Browser]
    UI[React UI]
    Repo[Data Repository Layer]
  IDB[(IndexedDB)]
    Outbox[Sync Outbox]
    SW[Service Worker]
    UI --> Repo
    Repo --> IDB
    Repo --> Outbox
    SW --> UI
  end

  subgraph online [When Online]
    API[Express API]
    PG[(PostgreSQL)]
    API --> PG
  end

  Repo -->|read/write cache| IDB
  Outbox -->|POST /api/sync/push| API
  API -->|GET /api/sync/pull| Repo
  API -->|validate FIFO credit| PG
```

### 8.2 Outbox pattern (required)

Every offline write follows:

```
1. User submits form
2. Validate locally (required fields, qty > 0, etc.)
3. Generate clientMutationId (UUID v4)
4. Apply optimistic UI update (optional, flagged as "pending")
5. INSERT into sync_queue + entity snapshot tables
6. If online → immediately try syncWorker.push()
7. If offline → wait for 'online' event
8. On sync success → replace temp IDs with server IDs, mark synced
9. On sync failure → mark failed + store server message + allow edit/retry
```

### 8.3 Technology choices (recommended)

| Concern | Recommendation | Alternatives |
|---------|----------------|--------------|
| Local DB | **Dexie.js** (IndexedDB wrapper) | raw IndexedDB, sql.js (heavier) |
| PWA | **vite-plugin-pwa** | manual Workbox |
| Background sync | **Periodic sync on `online` event** + visible retry button | Background Sync API (limited iOS support) |
| State | Repository pattern wrapping existing `api.js` | TanStack Query + persist (larger refactor) |
| Idempotency | UUID per mutation in header `Idempotency-Key` | — |

### 8.4 New frontend modules (proposed)

```
frontend/src/
  offline/
    db.js                 # Dexie schema + migrations
    connectivity.js       # online detector + health ping
    syncWorker.js         # push/pull orchestration
    repositories/
      repShops.repo.js
      repProducts.repo.js
      syncQueue.repo.js
  context/
    OfflineContext.jsx    # status, queue count, trigger sync
  components/
    OfflineBanner.jsx
    SyncStatusPanel.jsx
  hooks/
    useOfflineMutation.js
```

---

## 9. Local data & sync design

### 9.1 IndexedDB schema (version 1 — rep scope)

> **Dexie upgrade policy:** Any schema change after v1 ships to real devices **requires** a Dexie `upgrade()` handler in `db.js`. Never bump the version number without one — Dexie will refuse to open on existing installs. Plan schema carefully before first release; adding indexes later is cheap, removing columns is not.

#### Table: `meta`

| Field | Type | Purpose |
|-------|------|---------|
| key | string | e.g. `lastPullCursor`, `lastFullSyncAt` |
| value | any | JSON |

#### Table: `sync_queue`

| Field | Type | Purpose |
|-------|------|---------|
| id | string (UUID) | Client mutation id = Idempotency-Key |
| entityType | string | `rep_invoice`, `sales_reference`, `rep_return`, `lost_call`, `cheque_upload`, `rep_shop_create` |
| entityId | string? | Local temp id until server assigns |
| payload | object | Full API body |
| dependencies | string[] | e.g. cheque upload must sync before invoice |
| status | enum | `pending`, `syncing`, `synced`, `failed`, `conflict` |
| attempts | number | Retry count |
| lastError | string? | Server message |
| createdAt | ISO string | — |
| syncedAt | ISO string? | — |

#### Table: `routes`, `shops`, `products`, `rep_stock_batches`

Mirror server DTOs from existing GET endpoints + `updatedAt` / `serverVersion`.

#### Table: `blobs` (cheque images)

| Field | Type |
|-------|------|
| id | UUID |
| queueItemId | FK to sync_queue |
| blob | Blob |
| mimeType | string |

### 9.2 Sync worker algorithm

```
function onConnectivityRestored():
  if syncInProgress: return
  syncInProgress = true
  try:
    // 1. Upload blobs first (cheque images)
    for item in sync_queue where status=pending and entityType=cheque_upload:
      POST /api/rep/cheque-image (multipart)
      store returned path in dependent invoice payload

    // 2. Push mutations in dependency order (FIFO per createdAt)
    batch = nextPendingBatch(max=10)
    response = POST /api/sync/push { mutations: batch }
    apply results per item (success | failed | conflict)

    // 3. Pull server deltas
  pull = GET /api/sync/pull?since=cursor
    merge into local tables

  finally:
    syncInProgress = false
    emit syncComplete event
```

### 9.3 Retry policy

| Attempt | Delay |
|---------|-------|
| 1 | Immediate |
| 2 | 5s |
| 3 | 30s |
| 4 | 2m |
| 5+ | 5m (cap) |
| Manual | User taps "Retry" on failed item |

### 9.4 Pessimistic local stock (recommended)

To reduce false offline sales:

```
localAvailableQty = sum(rep_stock_batches.qty_available)
                 - sum(pending_outbox_qty_for_product)
```

Show warning if `requestedQty > localAvailableQty` but still allow save (business may want "try sync anyway") — **configurable**.

---

## 10. Conflict resolution & business rules

### 10.1 Conflict types

| Type | Example | Resolution |
|------|---------|------------|
| **Stock insufficient** | Rep sold 10 offline; warehouse adjusted stock to 3 | Reject or partial fulfill (policy) |
| **Credit exceeded** | Outstanding grew while offline | Reject invoice; rep contacts admin |
| **Duplicate idempotency** | Same mutation retried | Server returns original result (200, same ids) |
| **Stale reference data** | Product deactivated | Reject with message; refresh catalog |
| **Sequence / numbering** | Server assigns invoice number | Client never pre-assigns final number |
| **Concurrent shop edit** | Admin changed shop credit tier | Server wins; notify rep |
| **New shop temp ID** | Rep creates shop offline; invoice references local temp shop ID | Dependency chain: sync shop first → replace temp ID in queued invoice payload before pushing |

### 10.2 Policies (must be signed off by client)

| Entity | Recommended policy | Options |
|--------|-------------------|---------|
| Rep invoice | **Server validates**; reject if stock/credit fail | A) Reject B) Partial line qty C) Admin approval queue |
| Pre-order (sales reference) | **Accept** with status `pending_sync` → `open` | Softer than invoice (no FIFO yet) |
| Return | Server validates return qty vs rep stock | Reject if invalid |
| Lost call | **Always accept** (low risk) | — |
| Cheque image | Upload before invoice; fail invoice if image fails | — |
| New shop (offline create) | **Accept** if name unique; replace temp ID in dependent queue items | Reject duplicate shop name with message |

### 10.3 User-facing conflict UI

For each `failed` / `conflict` queue item show:

- Operation type (Invoice #temp-xxx)  
- Shop name, date/time created offline  
- Server reason (plain language)  
- Actions: **Edit & retry**, **Discard**, **Contact admin** (copy details)

### 10.4 Audit trail (server)

New table `sync_audit_log` (see §16) recording:

- `client_mutation_id`, `user_id`, `entity_type`, `payload_hash`, `result`, `error_code`, `duration_ms`

---

## 11. Authentication offline

### 11.1 Current behavior

- Access token + refresh token in **`sessionStorage`**  
- Tab close loses session; offline refresh may fail if refresh token expired  

### 11.2 Required changes

| Item | Plan |
|------|------|
| Device session | On successful login, store **encrypted** refresh token + user profile in IndexedDB (not sessionStorage only) — **Phase 1** |
| Offline login | Allow app open if valid refresh exists and **offline grace** &lt; N days (e.g. 7) with PIN/biometric optional Phase 3+ |
| Token refresh | On `online`, refresh before sync push |
| Expired offline | Block new writes; allow read-only + "Login required" |
| Logout | Clear IndexedDB sync queue? **Policy:** warn if pending items; block logout until synced or user confirms discard |
| **Inactivity timer** | `AuthContext.jsx` has a 30-min inactivity auto-logout. Must be **suspended when `isOffline = true`** or the rep loses their session mid-shift. Extend grace to ≥ 8 h for rep role. — **Phase 1** |
| **401 redirect guard** | `api.js` interceptor does `window.location.href = '/login'` on failed refresh. Add `if (navigator.onLine)` check — never redirect while offline. — **Phase 1** |

### 11.3 Security note

Long-lived offline auth increases risk if device stolen — recommend:

- Short access token TTL unchanged  
- Optional device PIN for rep role  
- Remote revoke list (server flag `device_revoked_at`) checked on sync  

---

## 12. Module-by-module matrix

Legend: **O** = offline target, **R** = read cache only, **X** = online only, **P** = phased later

| Module | Pages (examples) | Phase | Offline mode | Sync priority | Notes |
|--------|------------------|-------|--------------|---------------|-------|
| **Rep — Dashboard** | `RepDashboard.jsx` | 2 | R | Low | KPIs stale offline OK |
| **Rep — Routes / Shops** | `RepRoutes.jsx`, `RepRouteShops.jsx` | 2 | R | High | Core navigation |
| **Rep — Shop actions** | `RepShopActions.jsx` | 2 | R | High | Credit card from cache |
| **Rep — Invoice wizard** | `RepInvoiceProducts/Payment/Confirm.jsx` | 3 | O | Critical | Replace sessionStorage draft |
| **Rep — Pre-order** | `RepPreOrder*.jsx` | 3 | O | High | Softer validation |
| **Rep — Returns** | `RepReturnProducts.jsx`, hub | 3 | O | High | Stock validation at sync |
| **Rep — Cash collect** | `RepCashCollect.jsx` | 3 | O | Medium | Cheque = blob queue |
| **Rep — Lost call** | modal in `RepShopActions.jsx` | 3 | O | Medium | Low conflict risk |
| **Rep — Create shop** | `RepCreateShop.jsx` | 3 | O | Medium | New shop created in field → queue; server assigns shop ID; dependent invoice must reference local temp ID until synced |
| **Rep — My stock** | `RepMyStock.jsx` | 2 | R | Medium | Show pending deductions |
| **Rep — EOD** | `RepEndOfDay.jsx` | 2–3 | R | Low | Include unsynced warning |
| **Rep — Reminders** | API in `rep.js` | 4 | P | Low | |
| **Admin — Invoices** | `Invoices.jsx`, `InvoiceDetail.jsx` | X | X | — | Office = online |
| **Loading sheets** | `LoadingSheets.jsx`, etc. | 5 | P | Medium | Warehouse tablet case |
| **Unloadings** | `Unloadings.jsx` | 5 | P | Medium | |
| **GRN / PO** | `Grn.jsx`, `PurchaseOrders.jsx` | X | X | — | |
| **Stock admin** | `InventoryStock.jsx`, adjustments | X | X | — | |
| **Production** | `ProductionOrders.jsx`, BOM | X | X | — | |
| **Customers / Shops admin** | `Customers.jsx`, `Shops.jsx` | X | R optional | Low | |
| **Reports** | `Reporting.jsx`, `StockReports.jsx` | X | X | — | |
| **Import** | `Import.jsx` | X | X | — | |
| **Users / permissions** | `Users.jsx` | X | X | — | |
| **Notifications** | bell UI | 4 | P | Low | Pull on reconnect |
| **Login** | `Login.jsx` | 1 | R shell | — | Must cache shell |

---

## 13. API specification (new & changed)

### 13.1 `POST /api/sync/push`

**Auth:** Bearer JWT (rep or authorized role)  
**Headers:** `Idempotency-Key` optional per mutation (also in body)

**Request:**

```json
{
  "deviceId": "uuid-stable-per-install",
  "mutations": [
    {
      "clientMutationId": "550e8400-e29b-41d4-a716-446655440000",
      "type": "rep_invoice_create",
      "createdAt": "2026-05-28T10:15:00+05:30",
      "payload": { }
    }
  ]
}
```

**Response:**

```json
{
  "success": true,
  "results": [
    {
      "clientMutationId": "550e8400-...",
      "status": "applied",
      "serverIds": { "invoiceId": 12345, "invoiceNumber": "INV-2026-001234" }
    },
    {
      "clientMutationId": "...",
      "status": "rejected",
      "errorCode": "INSUFFICIENT_STOCK",
      "message": "Product X: need 10, available 3",
      "details": { "productId": 1, "requested": 10, "available": 3 }
    }
  ]
}
```

**Server rules:**

- Process in order received (per device)  
- Same `clientMutationId` twice → return same result (idempotent)  
- Each mutation in **DB transaction**  
- Reuse existing controllers (`createRepInvoice`, etc.) where possible  

### 13.2 `GET /api/sync/pull`

**Query:** `since` (ISO timestamp or monotonic cursor), `deviceId`  

**Response:**

```json
{
  "cursor": "2026-05-28T12:00:00Z",
  "changes": {
    "products": [],
    "shops": [],
    "repStockBatches": [],
    "productCategoryPrices": []
  }
}
```

### 13.3 `GET /api/sync/status` (optional)

Returns server-side view of pending conflicts for admin.

### 13.4 `POST /api/sync/bootstrap` (optional)

Single call to download full rep package (routes, shops, products, stock) — used on login and manual "Refresh data".

> **Pagination required from day 1:** `GET /api/rep/products` returns all products. On a slow mobile connection a large payload causes a timeout or bad UX. Design bootstrap with `limit` / `offset` or cursor pagination from the start — retrofitting it after devices are in the field is harder. Alternatively, split into separate calls per entity type so partial failures are recoverable.

### 13.5 Existing endpoints — changes

| Endpoint | Change |
|----------|--------|
| `POST /api/rep/invoices` | Accept `clientMutationId` in body; store in `sync_audit_log` |
| `GET /api/health` | Used for connectivity probe (already exists) |
| All write routes | Eventually idempotency support if expanded beyond rep |

---

## 14. Frontend implementation plan

### 14.1 Step-by-step tasks

| # | Task | Phase |
|---|------|-------|
| 1 | Add `vite-plugin-pwa`, icons, manifest | 1 |
| 2 | `OfflineContext` + `OfflineBanner` | 1 |
| 3 | Add Dexie + schema migrations | 2 |
| 4 | `repBootstrap.service.js` — download on login | 2 |
| 5 | Refactor rep list pages to use repository | 2 |
| 6 | `useOfflineMutation` hook | 3 |
| 7 | Migrate invoice draft from `sessionStorage` → IndexedDB | 3 |
| 8 | `SyncStatusPanel` page/modal | 3 |
| 9 | Wire cheque upload blob → queue → invoice dependency | 3 |
| 10 | E2E tests (Playwright) offline simulation | 3 |

### 14.2 Pages to modify (Phase 1–3)

| File | Change | Phase |
|------|--------|-------|
| `frontend/vite.config.js` | PWA plugin | 1 |
| `frontend/index.html` | manifest link | 1 |
| `frontend/src/main.jsx` | Register SW, OfflineProvider | 1 |
| `frontend/src/services/api.js` | Guard 401 redirect with `navigator.onLine`; Phase 3: network error → queue hook | **1** + 3 |
| `frontend/src/context/AuthContext.jsx` | Persist tokens to IndexedDB; suspend inactivity timer when offline | **1** |
| `frontend/src/pages/RepInvoice*.jsx` | Offline queue + local stock check | 3 |
| `frontend/src/pages/RepPreOrder*.jsx` | Offline queue | 3 |
| `frontend/src/pages/RepCreateShop.jsx` | Offline queue; temp shop ID dependency chain | 3 |
| `frontend/src/components/Layout.jsx` | Sync badge in rep header | 1 |

### 14.3 UX requirements

| State | UI |
|-------|-----|
| Offline | Amber banner: "Offline — changes will sync when connected" |
| Syncing | Blue banner + spinner + "Syncing 3 of 5…" |
| Sync failed | Red dot on menu; open Sync Status |
| Stale data | "Last updated 2 days ago — tap to refresh" |
| Pending writes | Invoice list shows badge "Pending sync" |

---

## 15. Backend implementation plan

### 15.1 New files

```
backend/src/
  routes/sync.js
  controllers/sync.controller.js
  services/sync/
    syncPush.service.js
    syncPull.service.js
    idempotency.service.js
  migrations/0xx_sync_audit.sql
```

### 15.2 Controller reuse strategy

Do **not** duplicate business logic. `syncPush.service.js` should call:

- `createRepInvoice` logic (extract shared function if needed)  
- Sales reference create  
- Rep return create  
- Lost call create  

Extract core validation from HTTP handlers into **service functions** accepting `(payload, user, clientMutationId, dbClient)`.

### 15.3 Idempotency storage

```sql
-- see §16
CREATE TABLE sync_idempotency (
  client_mutation_id UUID PRIMARY KEY,
  user_id INT NOT NULL,
  entity_type VARCHAR(64) NOT NULL,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

Retention: 90 days minimum (for dispute resolution).

### 15.4 Error codes (standardize)

| Code | HTTP | Meaning |
|------|------|---------|
| `INSUFFICIENT_STOCK` | 409 | FIFO rejection |
| `CREDIT_LIMIT_EXCEEDED` | 409 | Credit rules |
| `SHOP_NOT_FOUND` | 404 | Stale shop |
| `PRODUCT_INACTIVE` | 409 | Catalog changed |
| `DUPLICATE_MUTATION` | 200 | Idempotent replay |
| `VALIDATION_ERROR` | 422 | Payload invalid |

---

## 16. Database & migrations

### 16.1 New tables (proposed migration `0xx_sync.sql`)

```sql
CREATE TABLE sync_idempotency (
  client_mutation_id UUID PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  device_id UUID,
  entity_type VARCHAR(64) NOT NULL,
  request_payload JSONB,
  result_status VARCHAR(32) NOT NULL,
  result_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sync_idempotency_user_created
  ON sync_idempotency (user_id, created_at DESC);

CREATE TABLE sync_audit_log (
  id BIGSERIAL PRIMARY KEY,
  client_mutation_id UUID,
  user_id INTEGER NOT NULL REFERENCES users(id),
  device_id UUID,
  entity_type VARCHAR(64) NOT NULL,
  operation VARCHAR(32) NOT NULL,
  success BOOLEAN NOT NULL,
  error_code VARCHAR(64),
  message TEXT,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Optional: `device_registrations` for revoke list.

### 16.2 Existing tables

No change to core FIFO schema required; server validation remains in transactions.

---

## 17. Security & compliance

| Topic | Requirement |
|-------|-------------|
| HTTPS | Mandatory in production for SW + secure cookies if used |
| Data at rest | IndexedDB not encrypted by browser — sensitive fields minimized in cache |
| PII on device | Shop names, addresses, phone — treat device as sensitive |
| Token storage | Prefer httpOnly cookies **or** encrypted IndexedDB wrapper (evaluate) |
| Revocation | Admin can revoke device; sync push returns 401 |
| Queue tampering | Server validates all business rules; never trust client stock |
| GDPR / local law | Document what is stored offline and retention |

---

## 18. Testing strategy

### 18.1 Unit tests

- Idempotency: same `clientMutationId` twice → one DB row  
- Stock rejection payload parsing  
- Local pessimistic stock calculator  

### 18.2 Integration tests

- Push 10 mutations in order  
- Push with insufficient stock → correct error code  
- Cheque blob dependency order  

### 18.3 E2E (Playwright)

| Scenario | Steps |
|----------|-------|
| Offline invoice | Login → go offline (devtools) → create invoice → online → verify in admin |
| Interrupted sync | Kill network mid-push → retry → no duplicate invoice |
| Expired token | Offline 8h mock → refresh on online |
| Tab close | Close tab with pending queue → reopen → queue persists |

### 18.4 Field pilot

- 2–3 reps, 1 week, mixed connectivity areas  
- Daily log: failed syncs, reasons, UX friction  

---

## 19. UAT & rollout

### 19.1 UAT checklist (excerpt)

- [ ] Install PWA on Android  
- [ ] Complete invoice fully offline → sync → appears in accountant invoice list  
- [ ] Insufficient stock at sync → rep sees clear message, can edit qty  
- [ ] Airplane mode 4 hours → multiple shops → all sync  
- [ ] Duplicate retry does not double invoice  
- [ ] Logout blocked or warned with pending queue  
- [ ] Admin stock change while rep offline → sync behavior matches signed policy  

### 19.2 Rollout plan

| Stage | Audience | Duration |
|-------|----------|----------|
| Alpha | Internal QA | 1 week |
| Beta | 2–3 reps | 2 weeks |
| GA | All reps | After beta KPIs met |
| Admin / warehouse | Online only until Phase 5 | — |

### 19.3 Feature flags

Use env or `system_settings`:

- `OFFLINE_REP_ENABLED=true|false`  
- `OFFLINE_STRICT_STOCK=true|false` (block vs warn on local stock)  

---

## 20. Effort, timeline, and team

### 20.1 Rough estimates (1 senior full-stack dev)

| Phase | Duration | Cumulative |
|-------|----------|------------|
| 0 Discovery | 1 week | 1 w |
| 1 PWA + connectivity UI | 1–2 weeks | 2–3 w |
| 2 Read cache | 2–3 weeks | 4–6 w |
| 3 Write queue + sync API | 4–6 weeks | 8–12 w |
| 4 Pull deltas | 2–4 weeks | 10–16 w |

**Phase 1–3 (usable rep offline): ~8–12 weeks**  
**With Phase 4 + polish + UAT: ~12–16 weeks**

Add **+30–50%** if same dev maintains existing ERP features in parallel.

### 20.2 Suggested team

| Role | Responsibility |
|------|----------------|
| Full-stack dev | PWA, Dexie, sync API, rep pages |
| Backend dev | Idempotency, FIFO integration, audit |
| QA | E2E offline scenarios |
| Product owner (client) | Sign conflict policies |
| DevOps | HTTPS, cache headers for SW |

---

## 21. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| Rep oversells offline | High | High | Pessimistic local stock + clear sync failure |
| Duplicate invoices on retry | Medium | High | Idempotency keys |
| IndexedDB cleared by user | Medium | Medium | Warn; export pending queue (future) |
| iOS PWA limitations | Medium | Medium | Primary target Android; document iOS limits |
| Scope creep to full ERP | High | High | Strict phase gates in this doc |
| JWT expired long offline | Medium | Medium | Offline grace + refresh on online |
| Large bootstrap payload | Low | Medium | Paginate bootstrap API |
| Developer complexity | High | Medium | Repository layer; don’t fork 76 pages at once |

---

## 22. Alternatives considered

| Alternative | Pros | Cons | Verdict |
|-------------|------|------|---------|
| **Native Android app** (React Native / Flutter) | Best offline DB, background sync | Second codebase | Consider if PWA insufficient |
| **Local LAN server on van** | Full ERP on mini-PC | Hardware cost, ops burden | Overkill for most |
| **Queue-only (no read cache)** | Smaller build | Rep can’t browse shops offline | Too weak |
| **Full PostgreSQL replica on device** | Theoretical full offline | Massive size, conflict hell | Reject |
| **Manual export/import Excel** | Simple | Not real-time sync | Reject for field flow |

**Recommendation:** PWA + IndexedDB outbox for rep flows first.

---

## 23. VPS / hosting note

Changing VPS **does not** require application code changes for offline sync. Offline sync is a **client + API feature**, independent of server host.

When moving VPS:

- Copy `.env.production`, database, uploads volume  
- Update DNS / SSL  
- Update `CLIENT_URL` and Traefik `Host()` if domain changes  

See root `.env.example` and `docker-compose.prod.yml`.

---

## Appendix A — File inventory

### A.1 New files (planned)

| Path | Purpose |
|------|---------|
| `docs/files/Offline_Sync_Master_Plan.md` | This document |
| `frontend/src/offline/db.js` | Dexie schema |
| `frontend/src/offline/syncWorker.js` | Push/pull |
| `frontend/src/context/OfflineContext.jsx` | Global state |
| `frontend/src/components/OfflineBanner.jsx` | UI |
| `backend/src/routes/sync.js` | Sync routes |
| `backend/src/controllers/sync.controller.js` | Handlers |
| `backend/src/migrations/0xx_sync.sql` | Idempotency tables |

### A.2 Existing files to leverage (no rewrite — targeted edits only)

| Path | Relevance | Change needed |
|------|-----------|---------------|
| `frontend/src/services/api.js` | Axios interceptors | Guard 401 redirect with `navigator.onLine`; Phase 3: queue offline writes |
| `frontend/src/context/AuthContext.jsx` | Session + inactivity timer | Suspend 30-min timer when offline; persist tokens to IndexedDB |
| `frontend/src/pages/RepInvoice*.jsx` | sessionStorage drafts → migrate | Replace draft storage with IndexedDB outbox |
| `frontend/src/pages/RepCreateShop.jsx` | New shop in field | Add to offline queue; temp ID dependency |
| `backend/src/routes/rep.js` | Rep endpoints | Accept `clientMutationId` in write routes |
| `backend/src/services/stockFifo.service.js` | Server stock authority | No change — stays server-authoritative |
| `backend/src/routes/health.js` | Connectivity probe | No change — used as-is for heartbeat |
| `docs/SalesRep_Field_Flow_Analysis.md` | Field flow reference | — |
| `docs/rep-dashboard-build-plan.md` | Rep module scope | — |

---

## Appendix B — Glossary

| Term | Definition |
|------|------------|
| **PWA** | Progressive Web App — installable web app with service worker |
| **Outbox** | Local queue of mutations waiting to sync |
| **Idempotency** | Same request twice = same result, no duplicate side effects |
| **FIFO** | First-in-first-out stock batch deduction |
| **Bootstrap** | Initial/download of reference data to device |
| **Optimistic UI** | Show success before server confirms (must mark pending) |
| **Cursor** | Token/timestamp for incremental pull sync |

---

## Appendix C — Decision log template

Record client sign-off here as decisions are made.

| Date | Decision | Options considered | Chosen | Owner |
|------|----------|-------------------|--------|-------|
| | Invoice stock conflict | Reject / Partial / Admin queue | | |
| | Offline auth grace period | 3 / 7 / 14 days | | |
| | Strict local stock block | Yes / No | | |
| | Phase 1 scope | Rep only / + warehouse | | |
| | iOS support required | Yes / No | | |

---

## Document history

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-05-28 | NIOLLA / AI assist | Initial master plan |
| 1.1 | 2026-05-29 | NIOLLA / AI assist | Codebase review: inactivity timer offline gap; 401 redirect guard; token migration moved to Phase 1; RepCreateShop added to module matrix + queue; Dexie upgrade policy; bootstrap pagination requirement; updated Appendix A with change notes |

---

*End of document*
