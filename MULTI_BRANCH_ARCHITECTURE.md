# Multi-Branch (Multi-Inventory) Architecture & Implementation Plan

**Status:** Proposal — pending approval. No code written yet.
**Author:** Architecture review (Claude)
**Date:** 2026-10-04
**Scope:** Let one client operate **multiple branches** (separate inventories), where normal users log into **one branch only** and the admin can **switch between branches**.

---

## 0. TL;DR

- The system today is **single-company / single-database**. Every one of ~170 backend files calls one shared `pool.query(...)` with **unqualified SQL** (`FROM products`), and `company_profile` is a hardcoded singleton.
- **Recommended approach: schema-per-branch** (one PostgreSQL database, one *schema* per branch). Because all SQL is unqualified, we route each request with `SET search_path TO "<branch>", public` and **every existing query automatically hits the right branch with almost no query edits**.
- **Rejected approach: a `branch_id` column on every table** (row-level). Too invasive and too risky for a raw-SQL codebase with no central query layer — hundreds of queries, any miss = a data leak.
- **The word "shop" is already taken** — it means the *customer outlets* reps visit. The client's locations are called **"branches"** throughout this document and in the code.
- **Impact is bounded:** auth/login, the DB connection layer, the migration runner, and the offline sync layer. The ~170 business-query files stay essentially untouched.
- **Risk:** medium. The two sensitive spots are (1) per-request `search_path` routing on a pooled connection and (2) namespacing the offline IndexedDB cache per branch.

---

## 1. Terminology (read this first)

| Term | Meaning in this system | Notes |
|------|------------------------|-------|
| **shop** | A **customer** retail outlet that a sales rep visits | Already deeply embedded: `shop_location`, `shop_visits`, `shop_number`, `shop_discount_limit`, `shop_whatsapp`, geofences. **Do NOT reuse this word.** |
| **branch** | **The client's own business location / warehouse / inventory** | This is the NEW concept this document introduces. Each branch has its own products, stock, invoices, finances, etc. |
| **tenant / schema** | The PostgreSQL schema that physically holds one branch's data | `branch1`, `branch2`, … |
| **shared / public** | Data common to all branches (logins, roles, branding) | Lives in the `public` schema. |

> Pick the final customer-facing word before coding — candidates: **Branch**, **Location**, **Warehouse**, **Company**. This document uses **Branch**.

---

## 2. Current architecture (evidence)

Findings from reading the codebase (not assumptions):

1. **Single pool, single database.** [`backend/src/config/db.js`](backend/src/config/db.js) creates one `pg.Pool` from `DB_NAME` and exports it. Every controller/service does `const pool = require('../config/db')` and calls `pool.query(...)`.
2. **No central data-access layer / no ORM.** SQL is hand-written and spread across **37 controllers + ~40 services**. Example: [`products.controller.js:37`](backend/src/controllers/products.controller.js#L37) → `SELECT ... FROM products p`.
3. **All table names are unqualified.** No `public.` prefixes and **no `search_path` usage anywhere** in the codebase. (This is the single most important fact — it makes schema routing possible with near-zero query changes.)
4. **~89 tables across 63 migrations** in [`backend/src/migrations/`](backend/src/migrations/), applied in filename order by [`migrate.js`](backend/src/scripts/migrate.js).
5. **Built single-company on purpose.** [`056_super_admin_branding.sql`](backend/src/migrations/056_super_admin_branding.sql) defines `company_profile` as a **singleton** (`id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1)`); `super_admin` is the "platform installer."
6. **Auth is lightweight.** JWT payload is `{ id, username, role }` ([`jwt.js`](backend/src/utils/jwt.js)); login joins `users → roles` ([`auth.controller.js:33`](backend/src/controllers/auth.controller.js#L33)); the `authenticate` middleware re-checks the user and role on every request ([`authenticate.js`](backend/src/middleware/authenticate.js)). **No branch/tenant concept exists.**
7. **Transactions acquire their own client.** ~189 uses of `pool.connect()` / `BEGIN` across 35 files (e.g., [`production.controller.js`](backend/src/controllers/production.controller.js), [`syncPush.service.js`](backend/src/services/syncPush.service.js)). The routing mechanism **must** cover `pool.connect()`, not just `pool.query()`.
8. **Frontend is an axios client with a heavy offline layer.** [`frontend/src/services/api.js`](frontend/src/services/api.js) (`baseURL: '/api'`, Bearer token from the offline `authStore`) plus a large Dexie/IndexedDB sync layer in [`frontend/src/offline/`](frontend/src/offline/) (repositories, `syncWorker`, `warehouseBootstrap`).

---

## 3. Options considered & decision

### Option A — Row-level (`branch_id` column on every table) ❌ Rejected
Add `branch_id` to ~70 operational tables and filter every query by it.

- **Why it's wrong here:** there is no central query layer, so the filter must be added to **hundreds of hand-written queries**. Unique constraints (~70) and all number sequences (invoice/receipt/STN) would become composite per-branch. **Any single missed query = cross-branch data leak or a wrong-branch write.** Highest risk to the currently-working system.
- Postgres Row-Level Security could *backstop* isolation, but you'd still add the column everywhere and set it on every insert. Still a huge change.

### Option B — Schema-per-branch ✅ **Recommended**
One database, one PostgreSQL **schema** per branch; shared data in `public`. Route each request with `SET search_path`.

- **Why it fits:** all SQL is unqualified, so `SET search_path TO "branch2", public` transparently points every existing query at that branch. **Near-zero changes to the 170 business-query files.** Strong isolation (separate namespaces), per-branch sequences/constraints for free, single DB (one backup, one connection config), and you can still `UNION` across schemas if combined reports are ever wanted.
- **Cost:** a carefully-written connection/routing layer and a per-schema migration runner.

### Option C — Database-per-branch (the original idea) ⚠️ Fallback
Each branch = its own database; plus a shared auth/directory database.

- **Works, hardest isolation, queries untouched** — but 4× backups/migrations/connection pools, and you *still* need a shared DB for auth (login must find the user before it knows their branch; admin spans all). More operational overhead than schema-per-branch for 4 branches of one company.
- **Keep as the choice only if** branches must live on physically separate servers or have separate backup/compliance boundaries.
- **Drop the "switch a global connection" idea either way** — with a shared pool that is a race condition. Branch selection must be **per-request context**, never a mutable global.

**Decision: Option B (schema-per-branch).**

---

## 4. Target architecture

### 4.1 Schema layout

```
PostgreSQL database "nde"
│
├── public         (SHARED — identity & platform)
│     branches               ← NEW registry of branches
│     roles
│     users                  ← + branch_id (home branch; NULL for admin/super_admin)
│     user_permissions
│     refresh_tokens
│     push_subscriptions
│     company_profile        (branding; shared for now)
│     system_settings        (global policy, e.g. time-lock; see §11 decisions)
│     schema_migrations      (see §8 for per-schema tracking)
│
├── branch1        (PER-BRANCH — full operational copy)
│     products, product_categories, product_category_prices
│     suppliers, purchase_orders, grn
│     stock, rep_stock, opening_stock_documents, production, …
│     customers (+ "shops"/outlets), customer_categories, customer credit/pdcs
│     sales_routes, sales_references, loading_sheets, unloadings
│     invoices, rep invoices, invoice_settlements, debit/credit notes
│     cash_advances, cash_handovers, distribution_expenses
│     finance_banks, bank_deposits, finance_cheques, reconciliation
│     notifications, rep_notes, shop_messages, shop_visits
│     number sequences (receipt / STN / bill) …
│
├── branch2        (identical table set, independent data)
├── branch3
└── branch4
```

**Rule of thumb:**
- **Shared (`public`):** who you are and how you log in (identity), plus platform-wide settings/branding.
- **Per-branch (`branchN`):** everything operational — anything you'd count as "this location's inventory, customers, money, or paperwork."

> Cross-schema foreign keys are fine in one direction: a `branchN` table's `... REFERENCES users(id)` resolves to `public.users` under `search_path = branchN, public`. No `public` table should reference a `branchN` table.

### 4.2 The `branches` registry (new, in `public`)

```sql
CREATE TABLE branches (
  id          SERIAL PRIMARY KEY,
  code        VARCHAR(30)  UNIQUE NOT NULL,      -- e.g. 'COLOMBO'
  name        VARCHAR(120) NOT NULL,             -- display name
  schema_name VARCHAR(63)  UNIQUE NOT NULL,      -- e.g. 'branch1' (Postgres identifier)
  is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
```

`users` gains a home branch:

```sql
ALTER TABLE users ADD COLUMN branch_id INTEGER REFERENCES branches(id);
-- NULL = admin/super_admin (spans all branches). Normal users: NOT NULL in practice.
```

---

## 5. The core mechanism — per-request `search_path` routing

This is the heart of the change and the main engineering task. Goal: **set the branch once per request, have every existing `pool.query` and `pool.connect()` use it, and reset it cleanly afterward — without editing the 170 query files.**

### 5.1 How it works (recommended: `AsyncLocalStorage` + one request-scoped client)

1. After `authenticate`, a new `branchContext` middleware determines the active schema (see §6), **checks out one client from the pool**, runs `SET search_path TO "<schema>", public` on it, and stores it in an `AsyncLocalStorage` (ALS) store for the duration of the request.
2. The exported `db` module is **wrapped** so that:
   - `pool.query(...)` → uses the ALS request client if present, else falls back to the raw pool (for startup/cron/auth-before-context, which correctly target `public`).
   - `pool.connect()` → returns the **same** request-scoped client, with `.release()` turned into a **no-op** (the request lifecycle owns the client). This is what makes the ~189 transaction call-sites keep working unchanged.
3. On response finish/close, the middleware runs `RESET ALL` (or `SET search_path TO public`) on the client and **releases it back to the pool** — so the pooled physical connection never carries one branch's `search_path` to another branch's next request.

### 5.2 Illustrative sketch (not final code)

```js
// config/db.js  (wrapped)
const { Pool } = require('pg');
const { AsyncLocalStorage } = require('async_hooks');

const rawPool = new Pool({ /* same config as today */ });
const als = new AsyncLocalStorage();   // store = { client }

function current() { return als.getStore()?.client; }

module.exports = {
  als,
  rawPool,
  // Controllers keep calling pool.query(...) unchanged:
  query: (text, params) => (current() ?? rawPool).query(text, params),
  // Transaction code keeps calling pool.connect() unchanged:
  connect: async () => {
    const c = current();
    if (c) return Object.assign(Object.create(c), { release() {} }); // no-op release
    return rawPool.connect();  // outside a request (scripts/cron)
  },
};
```

```js
// middleware/branchContext.js  (runs AFTER authenticate)
const { als, rawPool } = require('../config/db');

module.exports = async function branchContext(req, res, next) {
  const schema = req.activeSchema;           // resolved in §6 ('public' for admin-no-selection)
  const client = await rawPool.connect();
  try {
    await client.query(`SET search_path TO "${schema}", public`); // schema is validated, not user text
    res.on('finish', async () => { try { await client.query('RESET ALL'); } finally { client.release(); } });
    als.run({ client }, next);
  } catch (e) { client.release(); next(e); }
};
```

### 5.3 Safety notes

- **Never interpolate raw user input into `search_path`.** The schema name comes from the validated `branches` registry (looked up by `branch_id`), not from a request field. Validate it matches `^[a-z0-9_]+$`.
- **One client per request** slightly reduces pool concurrency. At this scale (4 branches, modest concurrent users) it's fine; size the pool accordingly (`max`).
- **Always reset + release**, even on error paths (`res.on('finish')` + `res.on('close')`), or a branch's `search_path` can leak to the next checkout of that physical connection. This is the #1 correctness risk — it must be covered by tests.
- **Code that runs outside a request** (migrate/seed scripts, startup cache warmers, cron) has no ALS store and falls back to the raw pool on `public`. Any such job that touches **per-branch** tables must be made branch-aware explicitly (see §10 gotchas — e.g. `computeAlertsSnapshot`).

---

## 6. Auth & branch resolution

### 6.1 At login ([`auth.controller.js`](backend/src/controllers/auth.controller.js))
- `users` is shared (`public`), so login works before any branch context is set (it only touches `users`/`roles`/`refresh_tokens`).
- Resolve the user's branch and embed it in the token:

```js
// after fetching the user (+ u.branch_id), look up schema from branches
const payload = { id, username, role, branchId: user.branch_id, schema: branch?.schema_name };
```

### 6.2 On every request ([`authenticate.js`](backend/src/middleware/authenticate.js) → new `branchContext`)
- `authenticate` already runs first and queries `public` tables (users/roles/system_settings) — unchanged and correct.
- Then `branchContext` computes `req.activeSchema`:

```js
if (req.user.role === 'admin' || req.user.role === 'super_admin') {
  // admin may select a branch (header 'X-Branch-Id' or ?branchId); none = view shared/public only
  req.activeSchema = resolveSchemaFromId(req.header('X-Branch-Id')) || 'public';
} else {
  // normal user: forced to their OWN branch from the signed token — client input ignored
  req.activeSchema = req.user.schema;
}
```

- **Security rule:** for non-admins the schema is derived from the **signed token**, never from a header/body. A rep cannot reach another branch by tampering with a request.
- Wire order in the router: `authenticate → branchContext → authorize(...) → handler`.

### 6.3 Admin branch switching
- Admin's selected branch lives in their session/UI and is sent as `X-Branch-Id` on each request (or re-issued in a short-lived token on switch). **No server-side global, no reconnect** — just a per-request header the backend validates against `branches`.

---

## 7. Provisioning a new branch

A new branch = create a schema + run all migrations into it + register it + create its users.

```sql
CREATE SCHEMA branch2;
-- then apply every migration file into branch2 (see §8)
INSERT INTO branches (code, name, schema_name) VALUES ('KANDY','Kandy','branch2');
```

Provide a script `npm run branch:create -- --code KANDY --name "Kandy"` that does all three steps in a transaction.

---

## 8. Migration runner changes ([`migrate.js`](backend/src/scripts/migrate.js))

Today it applies `*.sql` in order to the one (public) search path. Changes:

1. **Split migrations into two sets:**
   - `migrations/shared/` → applied once to `public` (roles, users, branches, refresh_tokens, branding, settings…).
   - `migrations/branch/` → applied into **every** branch schema.
   *(Alternatively keep one folder and tag each file, but two folders is clearer.)*
2. **Per-schema tracking:** make `schema_migrations` carry a `schema_name` column (or keep one `schema_migrations` table per schema). The runner loops: for each row in `branches`, `SET search_path TO "<schema>", public` then apply the branch migrations not yet recorded for that schema.
3. **Idempotent & ordered** exactly as today (filename sort, `BEGIN/COMMIT` per file, record in tracking table).
4. Note the existing **duplicate numeric prefixes** (`012_*`, `056_*`) — harmless (alphabetical sort is deterministic) but keep in mind when adding files.

---

## 9. Data migration — make today's data "Branch 1"

Zero data loss; the current system becomes Branch 1.

**Plan:**
1. Create `public.branches` + `users.branch_id` (shared migration).
2. `CREATE SCHEMA branch1;`
3. **Move** all existing operational tables from `public` to `branch1`:
   `ALTER TABLE public.products SET SCHEMA branch1;` … for each per-branch table.
   (Identity/platform tables stay in `public`.)
4. `INSERT INTO branches (code,name,schema_name) VALUES ('MAIN','Main Branch','branch1');`
5. Set every existing user's `branch_id` to Branch 1 (admins may be left NULL = all branches).
6. Verify the app behaves **identically** to today (all data now served from `branch1` via `search_path`).

> Do this on a **copy/backup first**. `ALTER TABLE … SET SCHEMA` is fast (metadata only) but must be done in a maintenance window with a verified backup.

---

## 10. Frontend changes

1. **Admin branch switcher (admin only).** A dropdown of active branches; selection stored in app state and sent as `X-Branch-Id` on every request. Add it to the admin layout; hide for non-admin roles.
2. **API client** [`api.js`](frontend/src/services/api.js): add a request interceptor that attaches `X-Branch-Id` from the stored admin selection (no change needed for normal users — their branch is in the token).
3. **Offline / IndexedDB namespacing (important).** The Dexie cache in [`frontend/src/offline/`](frontend/src/offline/) currently keys data per device. Because a rep belongs to one branch this is *mostly* fine, but you MUST:
   - **Namespace the IndexedDB database name per `branchId` (and/or userId)** so that if a different-branch user ever logs in on the same device, their cached products/stock/customers don't bleed across branches.
   - **Clear or switch the offline store on logout / branch change** (admin switching branches must not show stale cached data from the previous branch).
   - Audit `warehouseBootstrap`, `syncWorker`, and the `repositories/*` to confirm the branch dimension flows through the sync pull/push.

---

## 11. Edge cases & gotchas (the stuff that bites later)

| # | Issue | Handling |
|---|-------|----------|
| 1 | **`search_path` leaking across pooled connections** | Always `RESET ALL` + release on `finish` AND `close`. Cover with a test that interleaves two branches. **#1 risk.** |
| 2 | **Transactions via `pool.connect()`** (~189 sites) | Wrapped `connect()` returns the request client with no-op `release()`. Verify a few transaction-heavy flows (production, invoices, sync push). |
| 3 | **Background/cross-cutting jobs** touching per-branch tables (e.g. `computeAlertsSnapshot(pool)` fired at login; cron) | Make them loop over branches explicitly with the right `search_path`. They won't get a request ALS client. |
| 4 | **Number sequences** (invoice/receipt/STN, migrations 028/044/045/057) | Per-branch by default (independent numbering per branch). If the client wants globally-unique invoice numbers, that needs a shared sequence + prefixing — **decision needed.** |
| 5 | **File uploads** (cheque images, product images, logos via `multer`/`sharp`/`chequeImageStorage.service`) | Prefix stored paths with branch code to isolate and avoid collisions. |
| 6 | **`super_admin` / branding singleton** | Keep `company_profile` shared for now. If each branch needs its own letterhead/branding, promote it to per-branch later (small, additive change). |
| 7 | **Combined reports "for now"** | Not built now, but schema-per-branch keeps it cheap later: `UNION ALL` across branch schemas, or loop-and-aggregate. No re-architecture required. |
| 8 | **Who is a "user" vs a "salesperson"** | Rep **login** = shared `users` row with `branch_id`; their operational **salesperson/rep records, stock, invoices** = per-branch. Confirm the `salespersons`↔`users` linkage during implementation. |
| 9 | **System settings / time-lock** ([`authenticate.js`](backend/src/middleware/authenticate.js)) | Currently global. Decide: one global access-window, or per-branch hours. Default: keep global (shared). |
| 10 | **Idempotency keys** (038) | Keep shared/global (keyed by `Idempotency-Key` header). Confirm no per-branch collision assumptions. |
| 11 | **Connection pool sizing** | One client per in-flight request — raise `max` on the pool to match expected concurrency. |

---

## 12. Blast-radius / impact summary

| Area | Files | Change | Risk |
|------|-------|--------|------|
| DB connection layer | [`config/db.js`](backend/src/config/db.js) (+ new `middleware/branchContext.js`) | Wrap pool, ALS routing, reset/release | **Med-High** |
| Auth / login / token | [`auth.controller.js`](backend/src/controllers/auth.controller.js), [`authenticate.js`](backend/src/middleware/authenticate.js), [`jwt.js`](backend/src/utils/jwt.js) | Add branch to users/token; resolve schema per request | **Medium** |
| Migration runner | [`migrate.js`](backend/src/scripts/migrate.js) (+ shared/branch split, `branch:create` script) | Loop schemas; per-schema tracking | **Low-Med** |
| Schema / data move | migrations + one data-migration | `branches` table, `users.branch_id`, move tables to `branch1` | **Medium** (needs backup + window) |
| ~170 business-query files | controllers/services | **Essentially untouched** ✅ | **Low** |
| Frontend admin UI | layout + [`api.js`](frontend/src/services/api.js) | Branch switcher + `X-Branch-Id` header | **Low** |
| Frontend offline layer | [`frontend/src/offline/`](frontend/src/offline/) | Namespace IndexedDB per branch; clear on switch/logout | **Medium** |

**Overall: medium size, medium risk.** The current single-branch behavior is preserved throughout (everything becomes "Branch 1"); new branches are added incrementally with testing between each.

---

## 13. Phased implementation plan

> Each phase ends green (tests pass, app runs) before the next begins. Work on a feature branch; keep `main` deployable.

**Phase 0 — Prep & safety**
- Full DB backup + restore drill. Confirm Vitest + Playwright run clean on current `main` to establish a baseline.

**Phase 1 — Shared schema foundations (no behavior change)**
- Add `branches` table + `users.branch_id` (shared migration).
- Seed one branch `MAIN → branch1`; leave all data in `public` for now. App unchanged.

**Phase 2 — Routing layer (no behavior change yet)**
- Implement wrapped `config/db.js` (ALS) + `branchContext` middleware, defaulting everyone to `public`.
- Prove `pool.query` and `pool.connect()` both route correctly and reset. Add the interleaved-two-branch leak test.

**Phase 3 — Token & auth wiring**
- Put `branchId`/`schema` in the JWT at login; `branchContext` forces non-admins to their branch, lets admin pass `X-Branch-Id`.

**Phase 4 — Move Branch 1 into its own schema**
- Split migrations into `shared/` + `branch/`; update `migrate.js` for per-schema tracking.
- Data migration: `CREATE SCHEMA branch1` + `ALTER TABLE … SET SCHEMA branch1` for all per-branch tables. Verify app is **identical** to today.

**Phase 5 — Second branch end-to-end**
- `npm run branch:create -- --code KANDY`. Create a branch-2 user. Verify full isolation: branch-2 user sees only branch-2 data; branch-1 untouched.

**Phase 6 — Admin switcher + frontend**
- Branch dropdown for admin; `X-Branch-Id` header; offline IndexedDB namespacing + clear-on-switch.

**Phase 7 — Hardening**
- Edge cases from §11 (sequences, uploads, background jobs). Full regression (Vitest + Playwright). Load/concurrency check on pool sizing.

**Phase 8 — Rollout**
- Create the client's real branches, assign users, go live.

---

## 14. Testing strategy

- **Isolation test (critical):** two requests in flight for different branches must never see each other's data; assert `search_path` is reset after each request.
- **Auth test:** a non-admin token for branch1 that sends `X-Branch-Id: 2` is still served branch1 (header ignored for non-admins).
- **Transaction test:** a `pool.connect()` transaction (e.g. production/invoice flow) runs entirely in the correct schema and its no-op `release()` doesn't break request teardown.
- **Regression:** full existing Vitest suite + Playwright E2E, run against Branch 1 — must match today's behavior.
- **Offline test:** logging out / switching branch clears or swaps the IndexedDB namespace; no stale cross-branch data.

---

## 15. Rollback

- Phases 1–3 are additive and reversible (drop columns/table; routing defaults to `public`).
- Phase 4 (table move) is the point of no easy return — gated behind a verified backup. Rollback = restore backup. Everything before Phase 4 can be reverted by code revert alone.

---

## 16. Open decisions (need the client / you to confirm)

1. **Customer-facing name** for a "branch" (Branch / Location / Warehouse / Company).
2. **Invoice/receipt numbering** — independent per branch (default), or globally unique with a branch prefix?
3. **Branding** — one brand for all branches (default), or per-branch letterhead/logo?
4. **Access-window / time-lock** — one global schedule (default), or per-branch hours?
5. **Admin "view all"** — confirmed *not needed now*; we design so combined reporting is cheap to add later.
6. **Deployment** — single DB server for all branches (assumed), or any requirement for physically separate servers (which would push toward Option C)?

---

## 17. Effort estimate (rough)

| Phase | Effort |
|-------|--------|
| 1–3 (foundations, routing, auth) | ~3–5 days |
| 4 (schema split + data move + migration runner) | ~2–3 days |
| 5–6 (second branch, admin switcher, offline) | ~3–4 days |
| 7–8 (hardening, regression, rollout) | ~3–5 days |
| **Total** | **~2–3 weeks** of focused work, including testing |

> Estimate assumes no major surprises in the offline/sync layer; that layer is the most likely place to need extra time.

---

*End of proposal. Nothing here has been implemented — awaiting your approval and answers to §16 before any code is written.*
