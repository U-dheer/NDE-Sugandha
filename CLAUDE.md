# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

**Niolla Distributed Engine (NDE)** — an offline-first distribution ERP + field-sales platform, built for **Siyal Foods**, a food manufacturing/distribution company. Internally also referred to as "Vdrex Lanka ERP" (see `docs/ERP_Knowledge_Base.md`). White-labelable: company name/logo/colors are configurable at runtime via the branding system (`super_admin` only).

It covers the full business chain: **procurement → production → inventory → van/field sales → returns → finance & accounts**, built so field sales reps can work with **no internet** and sync when they reconnect.

For the full feature inventory (generated from the actual routes/controllers/pages), see **[FEATURES.md](FEATURES.md)** — read it before working on any module you're unfamiliar with; it's more detailed and current than anything summarized here. For end-user-facing module documentation, see `docs/ERP_Knowledge_Base.md`.

## Repository layout

```
backend/    Node.js/Express REST API (source of truth, PostgreSQL)
frontend/   React SPA + PWA (admin/warehouse/finance UI + mobile-first rep field app)
docker/     nginx config for docker-compose
backups/    standalone backup/restore tooling (rclone → Google Drive) for the prod DB
docs/       BRD/SRS/roadmap PDFs, ERP knowledge base, KT notes
scripts/    one-off SQL (setup_db.sql)
```

Two independent Node projects, each with its own `package.json`/`node_modules` — always `cd backend` or `cd frontend` before running package-manager commands.

## Commands

### Backend (`backend/`)
```bash
npm run dev              # nodemon src/server.js — dev server with autoreload
npm start                # node src/server.js — plain start
npm run migrate          # apply pending SQL migrations (src/migrations/*.sql, tracked in schema_migrations)
npm run seed             # seed data
npm run reset-db         # drop/recreate + reseed
npm run lint             # eslint src/
npm test                 # vitest run (all tests)
npx vitest run src/__tests__/branding.routes.test.js   # single test file
npx vitest run -t "some test name"                     # single test by name
npm run check:branding   # validates branding assets
```
Tests live in `backend/src/__tests__/*.test.js` (Vitest + Supertest). `vitest.config.js` aliases `config/db` to `src/__tests__/testMocks/db.js`, so tests never hit a real database — controllers/services must keep going through `require('../config/db')` (the pg `Pool`) for this mock to intercept correctly.

### Frontend (`frontend/`)
```bash
npm run dev           # vite dev server
npm run build         # vite build
npm run lint          # eslint .
npm run preview       # preview a production build
npm run preview:pwa   # build + preview with PWA/service-worker behavior active
npm run test:e2e      # playwright test
npm run test:e2e:ui   # playwright test --ui
```
No unit-test runner is configured on the frontend — only Playwright E2E (`frontend/e2e/`, config in `playwright.config.js`).

### Local environment
- Copy `.env.example` → `.env.development` (or `.env`) at the **repo root** (not inside `backend/`). Both `backend/src/server.js` and `backend/src/scripts/migrate.js` load `.env` then `.env.<NODE_ENV>` from the repo root, with a fallback also checked at `backend/.env.<NODE_ENV>`.
- Requires PostgreSQL. `docker-compose.yml` gives you `postgres` + `api` + `nginx` locally; `docker-compose.prod.yml` is the Coolify/Traefik-fronted production variant (adds the `frontend` container, healthchecks, no host port exposure).
- Required DB env vars (`DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`) are validated eagerly in `backend/src/config/db.js` — the process throws on boot if any are missing.

## Architecture

### Backend: routes → middleware → controller → service → pg

- `backend/src/app.js` wires every router under `/api/*`. Route order matters in a couple of places — read the comment above the `/api/rep/shop-returns` mounts before adding new `/api/rep/*` routes (a more specific path must be mounted before the generic `authorize('sales_rep','agent')`-gated `repRouter`, or admins get 403).
- Each route file (`backend/src/routes/*.js`) chains `authenticate` → `authorize(...roles)` (role-level, `backend/src/middleware/authorize.js`) → optionally `authorizeSubPerm` (fine-grained sub-permission, e.g. `invoices.extra_discount`) → `express-validator` checks → `validate` → controller.
- Controllers (`backend/src/controllers/*.controller.js`) parse the request and call services; services (`backend/src/services/*.service.js`) hold business logic and raw SQL against the shared `pg` `Pool` from `backend/src/config/db.js`.
- Role/permission source of truth is `backend/src/utils/permissions.js` (`ALL_MODULES`, `ROLE_DEFAULTS` per role). The frontend mirrors this in `frontend/src/utils/permissions.js` — **keep both in sync when adding a module**. Per-user overrides live in the `user_permissions` table (migration `019_user_permissions.sql`) and fall back to role defaults until loaded.
- **Idempotency**, two layers:
  - Online: `Idempotency-Key` header + `backend/src/middleware/idempotency.js`, backed by the `idempotency_keys` table — replays the stored response instead of re-running the handler.
  - Offline replay: `clientMutationId` + the `sync_idempotency` table, applied inside `sync.controller.js`.
- **Migrations** are plain numbered SQL files in `backend/src/migrations/` (`001_...sql` … `063_...sql`+), applied in filename order by `npm run migrate`, tracked in `schema_migrations`. There is no down-migration tooling — new migrations only.
- Background schedulers (stock alerts, push reminders) are started from `server.js`/`app.js` at boot (`startStockAlertScheduler`, `startReminderScheduler`) — not job queues, just in-process intervals.

### Inventory model — FIFO stock batches, 3+1 store types

Stock is tracked as **FIFO-ordered batches** (`stock_batches`, batch no / cost price / expiry / qty), scoped by `store_type`: `raw_material`, `finished_goods`, `marketing`, and `rep` (van stock, added later in `018_rep_stock.sql`). Consumption always deducts oldest-batch-first within a `(product_id, store_type)` pair.

**Do not build a "fix store type" batch edit or a batch hard-delete feature.** This was explicitly requested and explicitly rejected — see `docs/stock-correction-explanation.txt`. Editing a batch's `store_type` after it has been consumed corrupts FIFO history (it rewrites which store the already-consumed stock came from) and desyncs from any linked GRN record; deleting a partially-consumed batch either fails a DB FK constraint or leaves the consumed portion "unaccounted." The correct/existing mechanism for moving stock between stores is a **Stock Transfer (STN)** — draft → admin-approved, audit-logged, FIFO-safe (`stockTransfer` flows, `stock_transfers` table, routes under `/api/stock`).

### Offline sync — the "distributed" part

This is the architecturally distinctive part of the app; read `frontend/src/offline/` before touching sync behavior.

- **Client-side DB**: Dexie/IndexedDB, split into `frontend/src/offline/db.js` (rep reference data + outbox — bump the Dexie `version()` and add an `upgrade()` handler when changing stores, never bump without one) and a separate auth store (`authStore.js`). Per-domain repositories live in `frontend/src/offline/repositories/*.repo.js` (shops, routes, stock, invoices, returns, pre-orders, GRN, loading sheets, unloadings, cheque blobs, etc.).
- **Outbox / sync queue**: mutations created offline are queued (`syncQueue.repo.js`) and pushed by `frontend/src/offline/syncWorker.js` in client batches of 10; the server caps `POST /api/sync/push` at 20 mutations/request (`backend/src/routes/sync.js`).
- **Push** (`POST /api/sync/push`): replays queued mutation types server-side inside DB transactions — rep invoice, receipts settlement, invoice collect, rep/shop return, sales reference (pre-order), lost call, shop create, unloading create/update, GRN create. Adding a new offline-capable mutation type means wiring it into both the frontend repo/queue and `sync.controller.js`'s push handler.
- **Pull** (`GET /api/sync/pull`): incremental, `since`-timestamp based, **role-specific** — reps and warehouse users get different payload shapes (`syncPull.js` vs `syncPullWarehouse.js` on the frontend).
- **Temp-ID reconciliation**: offline-created shops/unloadings get client-generated temp IDs, remapped to real server IDs once synced (`tempShop.repo.js`, `tempUnloading.repo.js`).
- **Blobs** (cheque photos) upload separately via multipart *before* the JSON sync push, then the stored path is patched into the dependent queued mutation.
- Every mutation, per device, is recorded in `sync_audit_log` (success/failure, error code, duration) for diagnosing offline-sync bugs.

### Frontend structure

- `frontend/src/App.jsx` — single flat route table (~100 routes) split visually into Procurement / Inventory / Production / Sales & Distribution / Rep field flow / Finance sections. Every non-public route is wrapped in `ProtectedRoute` (`frontend/src/components/ProtectedRoute.jsx`), which checks a permission-module key against the logged-in user's effective permissions and auto-redirects reps to the rep dashboard vs. everyone else to the admin dashboard.
- `frontend/src/context/` — `AuthContext` (session/JWT), `BrandingContext` (white-label config, also cached offline), `OfflineContext` (connectivity + sync state), `ThemeContext` (light/dark).
- `frontend/src/pages/Rep*` — the dedicated mobile-first field-sales flow (route → shop → GPS check-in/geofence → invoice/pre-order/return/collect → EOD handover), all offline-capable. This is a distinct UX from the admin/warehouse/finance pages and worth treating as its own subsystem when making changes.
- `frontend/src/services/api.js` — shared Axios instance/interceptors for the online API. `bluetoothPrint.js` + `escpos.js` implement Web Bluetooth ESC/POS thermal receipt printing for reps.
- Some `services/dayN.js` files (`day3.js` … `day12.js`) are legacy naming from the original build timeline, not a real "day" concept — treat them as ordinary service modules by content, not by filename.

### Auth

JWT access + refresh tokens (`backend/src/middleware/authenticate.js`, `utils/jwt.js`), bcrypt password hashing, and a separate 6-digit PIN/passcode path (HMAC'd with `PASSCODE_HMAC_SECRET`) used for the rep app's lock screen. Six roles: `super_admin`, `admin`, `warehouse`, `accountant`, `sales_rep`, `agent` (agent ≈ sales_rep with an identical default permission set).

### Documents & exports

PDF generation is Puppeteer-based (`invoicePdf.service.js`, `returnPdf.service.js`, RTS/aging PDFs) — expect these to spin up headless Chromium; keep that in mind for perf/CI. Excel export uses ExcelJS/`xlsx` (`reportExport.service.js`). Cheque/branding images go through `sharp`.
