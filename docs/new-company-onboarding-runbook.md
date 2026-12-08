# New Company Onboarding Runbook

**Purpose:** stand up a fully isolated NDE instance for a new distributor company.

This is **not a code change**. NDE's deployment model is already "one instance per
company, separate database" (see
[white-label-branding-implementation-plan.md](white-label-branding-implementation-plan.md),
§2.1: *"Multi-tenancy: Not in scope — no `tenant_id` across shared tables"*). Onboarding
a new company means cloning the deployment, not modifying the application.

```
Company A (existing)                 Company B (new)
───────────────────────              ───────────────────────
Postgres DB: NDE_DB                  Postgres DB: <slug>_DB      ← separate server or separate DB, either is fine
Backend process, its own secrets     Backend process, its own secrets
Frontend build, its own CLIENT_URL   Frontend build, its own CLIENT_URL
company_profile row (branding)       company_profile row (its own branding)
Own backup destination               Own backup destination
```

No table in the schema is scoped by a tenant/company ID — isolation is 100% at the
database level. Two instances never share a connection pool, a JWT secret, or a row.

---

## 0. Before you start — decide these

| Decision | Example | Used for |
|---|---|---|
| Company slug (short, lowercase, no spaces) | `acme` | DB name, container/project naming, backup folder name |
| Production domain | `acme.niolla.tech` or their own domain | `CLIENT_URL`, Traefik `Host()` rule |
| Deployment target | New Coolify "application" on the same VPS, or a brand-new VPS | Decides whether you reuse `docker-compose.prod.yml` as-is or need to rename resources (see §4) |
| Who is the initial `super_admin` | name/email/phone | Account created after first login (see §5) |
| Company legal details | legal name, address, tax ID, logo file | Goes into `company_profile` at §5 |

---

## 1. Provision the database

Same two commands we used locally, against whichever Postgres server will host this
company (can be the same Postgres server as other companies, as long as the
**database name** is unique — Postgres roles/DBs are already isolated from each other):

```bash
psql -U <admin-role> -d postgres <<SQL
CREATE ROLE "<SLUG>_USER" WITH LOGIN PASSWORD '<generate-a-strong-password>';
CREATE DATABASE "<SLUG>_DB" OWNER "<SLUG>_USER";
GRANT ALL PRIVILEGES ON DATABASE "<SLUG>_DB" TO "<SLUG>_USER";
SQL
```

---

## 2. Generate fresh secrets

**Never reuse another company's `JWT_SECRET`, `JWT_REFRESH_SECRET`, or
`PASSCODE_HMAC_SECRET`.** If two instances shared a JWT secret, a token minted by one
company's backend would be accepted as valid by the other's — a real cross-tenant
auth bypass, even though the databases themselves are separate.

```bash
openssl rand -hex 48   # JWT_SECRET
openssl rand -hex 48   # JWT_REFRESH_SECRET
openssl rand -hex 32   # PASSCODE_HMAC_SECRET
```

---

## 3. Deploy the backend

Copy [.env.example](../.env.example) to this instance's env file and fill in:

- `NODE_ENV=production`
- `DB_HOST` / `DB_NAME` / `DB_USER` / `DB_PASSWORD` — from step 1
- `CLIENT_URL` — the exact production frontend origin (scheme+host, no path) — CORS
  will reject requests from anywhere else
- `JWT_SECRET` / `JWT_REFRESH_SECRET` / `PASSCODE_HMAC_SECRET` — from step 2
- `ADMIN_DEFAULT_PASSWORD` — used once by `npm run seed`, change after first login
- `SMTP_*` / `VAPID_*` — optional, this company's own values if they want invoice
  email / push reminders

Then, from `backend/`:

```bash
npm ci
npm run migrate
npm run seed
```

> **Known gotcha (already fixed in this repo):** migration `057_stn_number_sequence.sql`
> used to fail on a brand-new, empty database (`setval` to 0 is invalid). It's patched
> now — if you're running against an older checkout, pull the fix first.

> **Known gotcha:** `npm install` can hang trying to download Puppeteer's own bundled
> Chromium. Production already avoids this — `backend/Dockerfile` sets
> `PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true` and installs system `chromium` instead. If
> installing outside Docker, set `PUPPETEER_SKIP_DOWNLOAD=true` and point
> `PUPPETEER_EXECUTABLE_PATH` at a system Chrome/Chromium binary.

---

## 4. Deploy the frontend + reverse proxy

`docker-compose.prod.yml` is written for **one** instance (fixed Traefik router name
`nde`, fixed `Host(nde.niolla.tech)` rule, fixed Coolify network reference). For a
second company you have two clean options:

- **Recommended: a separate Coolify "application"** pointed at the same git repo.
  Coolify namespaces containers/networks per application automatically, so the
  hardcoded `nde` router name in `docker-compose.prod.yml` won't collide — just set
  that application's own env vars (DB_*, JWT_*, CLIENT_URL) and its own domain in
  Coolify's UI.
- **Manual docker compose on shared infra (no Coolify):** copy
  `docker-compose.prod.yml` to a per-company copy and rename anything that would
  collide if both stacks run on the same host: the `nde` router/service names
  (`traefik.http.routers.nde.*`, `traefik.http.services.nde.*`), the `nde_network`
  name, and the Compose **project name** (`docker compose -p <slug> ...`) so volumes
  (`postgres_data`, `uploads_data`) don't collide between companies.

Either way, the frontend itself needs no company-specific build config — it always
calls same-origin `/api/...`; routing is handled entirely by env vars and the reverse
proxy, not by anything baked into the React bundle.

---

## 5. First login — set up branding

Log in as the seeded `admin` (`ADMIN_DEFAULT_PASSWORD` from step 3), then:

1. Create the real `super_admin` account for this company, change/remove the default
   `admin` credentials.
2. Go to **Company Branding** (`super_admin`-only page) and fill in `company_profile`:
   legal name, display name, logo, favicon, primary/accent color, address, phone,
   tax ID, invoice footer text, bank details. This single record drives the login
   screen, PWA manifest/icons, invoices, PDFs, emails, and Bluetooth receipts for
   this instance — nothing else needs touching.
3. Run `npm run check:branding` (from `backend/`) to validate the uploaded assets.

---

## 6. Backups

The `backups/` service is per-instance. Give this company its own:
- `GDRIVE_TOKEN` (separate `rclone authorize drive` run — don't reuse another
  company's OAuth token)
- `GDRIVE_FOLDER` (e.g. `<slug>-backups` instead of the default `nde-backups`, so
  restores can never be pointed at the wrong company by mistake)

---

## 7. Smoke test before handing off

- [ ] `GET /api/health` returns `"database": "connected"`
- [ ] Login as the new `super_admin` works
- [ ] Branding (logo, colors, name) shows correctly on the login screen and PWA
- [ ] Create a test product, supplier, shop, and one invoice end-to-end
- [ ] Confirm `CLIENT_URL`/CORS is correct — API calls from the real production
      domain succeed, not just from `localhost`
- [ ] Confirm this instance's JWT secrets are *not* equal to any other instance's
      (sanity-check the env files side by side)
- [ ] Confirm backups are landing in this company's own Drive folder, not another
      company's

---

## What must differ per company (never copy these between instances)

`DB_NAME` / `DB_USER` / `DB_PASSWORD`, `JWT_SECRET`, `JWT_REFRESH_SECRET`,
`PASSCODE_HMAC_SECRET`, `CLIENT_URL`, `GDRIVE_TOKEN`, `GDRIVE_FOLDER`,
`company_profile` row, uploaded branding assets, the Traefik/Coolify router name if
deployed manually (§4).

## What's identical across every company

The entire codebase (`backend/`, `frontend/`) — no company-specific branches, no
forks, no conditional logic. One `git pull` upgrades every instance the same way;
each just has its own data and its own config.
