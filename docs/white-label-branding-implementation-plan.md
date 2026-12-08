# NDE White-Label Company Branding — Full Implementation Plan

**Project:** Niolla Distributed Engine (NDE)  
**Document version:** 1.0  
**Date:** 16 June 2026  
**Status:** Planning — awaiting implementation approval  

---

## Table of contents

1. [Executive summary](#1-executive-summary)
2. [Business context and requirements](#2-business-context-and-requirements)
3. [Current system analysis](#3-current-system-analysis)
4. [Architecture decisions](#4-architecture-decisions)
5. [Target architecture](#5-target-architecture)
6. [Data model specification](#6-data-model-specification)
7. [API specification](#7-api-specification)
8. [Super admin UI specification](#8-super-admin-ui-specification)
9. [Frontend branding system](#9-frontend-branding-system)
10. [Document and output branding matrix](#10-document-and-output-branding-matrix)
11. [Offline / field sales (PWA) integration](#11-offline--field-sales-pwa-integration)
12. [Complete file change inventory](#12-complete-file-change-inventory)
13. [Security and compliance](#13-security-and-compliance)
14. [Deployment and operations](#14-deployment-and-operations)
15. [Testing strategy](#15-testing-strategy)
16. [Implementation sprints and acceptance criteria](#16-implementation-sprints-and-acceptance-criteria)
17. [Risks and mitigations](#17-risks-and-mitigations)
18. [Out of scope (future phases)](#18-out-of-scope-future-phases)
19. [Appendix A — Default branding values](#appendix-a--default-branding-values)
20. [Appendix B — Branding field usage map](#appendix-b--branding-field-usage-map)

---

## 1. Executive summary

NDE is sold as a distribution ERP to multiple companies. Each customer receives **their own deployment instance** of the system. Today, every screen, invoice, report, email, and thermal receipt displays hardcoded **Niolla Distributed Engine (NDE)** branding.

This plan introduces:

- A new **`super_admin`** role for Niolla platform installers who configure each instance once at onboarding.
- A **`company_profile`** database record holding the distributor's identity (name, logo, phones, address, tax IDs, theme colors, invoice footer).
- Automatic propagation of that profile to **all user-facing surfaces** — login, sales rep mobile UI, invoices, credit notes, Excel/PDF reports, emails, and Bluetooth thermal receipts.
- **Explicit exclusion:** the internal **admin dashboard** retains NDE platform branding so Niolla operational chrome stays recognizable to platform admins.

After a super admin saves company details once, the system applies them everywhere without manual per-page configuration.

---

## 2. Business context and requirements

### 2.1 Business model

| Aspect | Decision |
|--------|----------|
| Deployment model | **One NDE instance per distributor company** (separate database + deployment) |
| Multi-tenancy | **Not in scope** — no `tenant_id` across shared tables |
| Customer portal | **Not in scope** — B2B customers (shops) do not log in; they receive branded documents |
| Branding trigger | Super admin configures once; system applies automatically |

### 2.2 Functional requirements

| ID | Requirement |
|----|-------------|
| FR-01 | Super admin can log in with elevated credentials |
| FR-02 | Super admin sees an extra navigation item: **Company Branding** |
| FR-03 | Super admin can set company legal name, display name, short name, tagline |
| FR-04 | Super admin can upload a company logo (PNG/JPG/WebP, max 2 MB) |
| FR-05 | Super admin can set phone numbers (primary + secondary), email, website |
| FR-06 | Super admin can set full postal address (structured fields) |
| FR-07 | Super admin can set tax ID and business registration number |
| FR-08 | Super admin can set primary and accent theme colors |
| FR-09 | Super admin can set invoice footer text and bank payment details |
| FR-10 | After save, login page shows company logo and name |
| FR-11 | After save, sales rep UI shows company branding |
| FR-12 | After save, all generated invoices use company header/footer |
| FR-13 | After save, all PDF and Excel reports use company name/logo |
| FR-14 | After save, invoice emails use company name and logo |
| FR-15 | After save, thermal Bluetooth receipts use company short name |
| FR-16 | Branding works offline for field sales reps |
| FR-17 | Admin dashboard **retains NDE branding** (not white-labeled) |
| FR-18 | Regular `admin` role cannot modify company branding |

### 2.3 Non-functional requirements

| ID | Requirement |
|----|-------------|
| NFR-01 | Branding API read endpoint responds in < 100 ms (cached) |
| NFR-02 | Logo upload validated server-side (MIME, size, dimensions) |
| NFR-03 | No secrets in `company_profile` or branding API responses |
| NFR-04 | Existing instances unchanged until super admin edits profile |
| NFR-05 | Uploaded logos persisted in Docker volume (survive container restart) |
| NFR-06 | Branding included in database backup scope |

---

## 3. Current system analysis

### 3.1 Technology stack

| Layer | Technology |
|-------|------------|
| API | Node.js 20+, Express 4, raw SQL via `pg` |
| Database | PostgreSQL 15 (56 migrations) |
| Frontend | React 19, Vite 8, Tailwind 4, PWA + Dexie (IndexedDB) |
| Auth | JWT (8h access, 7d refresh), bcrypt, role + module permissions |
| Documents | Puppeteer HTML→PDF, ExcelJS, xlsx |
| Deployment | Docker Compose (postgres, api, frontend, backup) |

### 3.2 Existing roles (no super admin today)

| Role | Description |
|------|-------------|
| `admin` | Full system access — top privilege today |
| `warehouse` | GRN, stock, production |
| `sales_rep` | Field sales, invoicing |
| `agent` | Loading sheets, bulk sales (treated like sales_rep) |
| `accountant` | Finance, reports, credit |

**Note:** `customer` is a **business entity** (B2B account), not a login role.

### 3.3 Existing branding stub (unused)

File: `frontend/src/config/branding.js`

```javascript
export const BRANDING = {
  appName: 'NDE',
  companyLegalName: 'Niolla Distributed Engine (NDE)',
  logoPath: '/nde.png',
  themeColor: '#1e4d8c',
  // ...
};
```

This file exists but is **not imported** by any component. All branding is hardcoded inline.

### 3.4 Hardcoded branding locations (audit)

#### Frontend (user-visible)

| File | Hardcoded content |
|------|-------------------|
| `frontend/index.html` | Title, favicon `/nde.png` |
| `frontend/src/components/NdeLogo.jsx` | Logo src `/nde.png`, alt "NDE" |
| `frontend/src/components/Layout.jsx` | Sidebar "NDE", "NDE-Niolla Distributed Engine" |
| `frontend/src/pages/Login.jsx` | Uses `NdeLogo` |
| `frontend/src/pages/LockScreen.jsx` | Logo + "Niolla Distributed Engine (NDE)" |
| `frontend/src/pages/Reporting.jsx` | ~10 print header/footer NDE strings |
| `frontend/src/pages/RepEndOfDay.jsx` | DCR print headers "NDE · Daily Collection Report" |
| `frontend/src/pages/RepInvoiceConfirm.jsx` | Print preview logo, WhatsApp `*NDE*` |
| `frontend/src/pages/RepSyncStatus.jsx` | "NDE · Field Sales" |
| `frontend/src/pages/OpeningStockPrint.jsx` | "NDE-Niolla Distributed Engine" |
| `frontend/src/pages/OpeningStockDocumentPage.jsx` | Same |
| `frontend/src/pages/Unloadings.jsx` | Inline print HTML "NDE" |
| `frontend/src/pages/UnloadingDetail.jsx` | Same |
| `frontend/src/pages/LoadingSheetDetail.jsx` | NDE references |
| `frontend/src/services/escpos.js` | Thermal header `ln('NDE')` |
| `frontend/src/sw.js` | Push notification title/icon |
| `frontend/vite.config.js` | PWA manifest name |

#### Backend (document generation)

| File | Hardcoded content |
|------|-------------------|
| `backend/src/templates/invoice.html` | Company name, tagline, footer (lines 245–250, 344) |
| `backend/src/templates/credit-note.html` | No branding header today — needs addition |
| `backend/src/templates/exchange-note.html` | No branding header today — needs addition |
| `backend/src/services/invoicePdf.service.js` | `getLogoDataUri()` loads `nde.png` |
| `backend/src/utils/excelBuilder.js` | Creator, company cell "NDE", subtitle |
| `backend/src/services/email.service.js` | Subject "Invoice … — NDE", body footer |
| `backend/src/controllers/reports.controller.js` | 3 PDF titles with "Niolla Distributed Engine (NDE)" |
| `backend/src/services/reportExport.service.js` | Generic PDF tables (title only, no logo) |

#### Excluded from white-labeling (keep NDE)

| File | Reason |
|------|--------|
| `frontend/src/pages/AdminDashboard.jsx` | Platform admin dashboard per requirement |
| `frontend/src/components/dashboard/DashboardHero.jsx` | Admin dashboard widget |
| `frontend/src/components/dashboard/HealthGauge.jsx` | "Live NDE signals" |
| `frontend/src/components/dashboard/TargetPanel.jsx` | Admin dashboard widget |

---

## 4. Architecture decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Tenancy | Per-instance singleton profile | Matches "one deployment per company" model; avoids `tenant_id` on 50+ tables |
| Profile storage | Dedicated `company_profile` table | Structured fields, validation, audit; better than JSON blob in `system_settings` |
| Role model | New `super_admin` above `admin` | Separates Niolla installer from company operations admin |
| Branding read API | Public `GET /api/branding` | Login page needs branding before authentication |
| Branding write API | `super_admin` only | Prevents company admin from changing identity |
| Logo storage | Filesystem `uploads/branding/` | Simple, works with Puppeteer base64; Docker volume mount |
| Frontend state | `BrandingContext` + sessionStorage cache | Single source of truth; fast reload |
| Offline | Include in sync pull + IndexedDB | Reps print invoices offline with correct branding |
| Admin dashboard | Keep NDE branding | Explicit user requirement |

---

## 5. Target architecture

### 5.1 High-level flow

```mermaid
flowchart TB
  subgraph onboarding [Instance onboarding - one time]
    SA[super_admin logs in]
    Form[Company Branding page]
    Upload[Logo upload]
    Save[PATCH /api/branding]
    SA --> Form --> Upload --> Save
    Save --> DB[(company_profile id=1)]
  end

  subgraph runtime [Every request / page load]
    DB --> Cache[branding.service cache]
    Cache --> PublicAPI[GET /api/branding]
    PublicAPI --> Context[BrandingContext]
    Context --> UI[React components]
    Cache --> PDF[PDF services]
    Cache --> XLS[Excel builder]
    Cache --> Mail[Email service]
    Context --> Offline[(IndexedDB branding)]
  end
```

### 5.2 Role and permission model

```mermaid
flowchart LR
  subgraph roles [Role hierarchy]
    SA[super_admin]
    AD[admin]
    WH[warehouse]
    SR[sales_rep]
    AG[agent]
    AC[accountant]
  end

  SA -->|"all admin modules + company_branding"| AD
  AD -->|"operations only"| WH
  AD --> SR
  AD --> AG
  AD --> AC
```

**New permission module key:** `company_branding`

- Granted to: `super_admin` only (in `ROLE_DEFAULTS`)
- Used by: route guard on `/super-admin/branding`, `PATCH /api/branding`, logo upload endpoints

### 5.3 Branding application zones

| Zone | Branding source | Notes |
|------|-----------------|-------|
| Login / LockScreen | Company profile | First thing users see |
| Sidebar Layout (non-admin-dash) | Company profile | Logo + display name |
| Sales rep `/rep/*` flow | Company profile | Mobile UI + bottom nav |
| Reporting print layouts | Company profile | All report print headers |
| Invoice PDF | Company profile | Full header block |
| Credit note / exchange note PDF | Company profile | Add branded header |
| Excel exports | Company profile | Logo row + company name |
| Email invoices | Company profile | Subject + embedded logo |
| Thermal ESC/POS | Company profile | `short_name` header |
| Push notifications (SW) | Company profile (cached) | Title + icon |
| Admin dashboard | **NDE defaults** | Unchanged |
| Super admin branding page | NDE footer optional | "Powered by NDE" subtle |

---

## 6. Data model specification

### 6.1 Migration: `038_super_admin_branding.sql`

```sql
-- Role
INSERT INTO roles (name, description)
VALUES ('super_admin', 'Platform installer — company branding and instance setup')
ON CONFLICT (name) DO NOTHING;

-- Company profile (singleton)
CREATE TABLE IF NOT EXISTS company_profile (
  id                    SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  legal_name            VARCHAR(200) NOT NULL,
  display_name          VARCHAR(120) NOT NULL,
  short_name            VARCHAR(40)  NOT NULL,
  tagline               VARCHAR(200),
  logo_path             VARCHAR(500),
  favicon_path          VARCHAR(500),
  primary_color         CHAR(7) NOT NULL DEFAULT '#1e4d8c',
  accent_color          CHAR(7) NOT NULL DEFAULT '#f59e0b',
  address_line1         VARCHAR(200) NOT NULL,
  address_line2         VARCHAR(200),
  city                  VARCHAR(100) NOT NULL,
  province              VARCHAR(100),
  postal_code           VARCHAR(20),
  country               VARCHAR(100) NOT NULL DEFAULT 'Sri Lanka',
  phone_primary         VARCHAR(30) NOT NULL,
  phone_secondary       VARCHAR(30),
  email                 VARCHAR(200),
  website               VARCHAR(300),
  tax_id                VARCHAR(50),
  business_registration VARCHAR(50),
  invoice_footer_text   TEXT,
  bank_details          JSONB NOT NULL DEFAULT '[]',
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by            INTEGER REFERENCES users(id)
);

-- Default row (matches current NDE branding — zero visual change)
INSERT INTO company_profile (
  legal_name, display_name, short_name, tagline,
  address_line1, city, country, phone_primary, email
) VALUES (
  'Niolla Distributed Engine (NDE)',
  'NDE',
  'NDE',
  'Niolla Distributed Engine',
  'Sri Lanka',
  'Colombo',
  'Sri Lanka',
  '+94',
  'info@niolla.com'
) ON CONFLICT (id) DO NOTHING;
```

### 6.2 `bank_details` JSON schema

```json
[
  {
    "bank_name": "Commercial Bank",
    "branch": "Colombo Main",
    "account_name": "ABC Distributors Pvt Ltd",
    "account_number": "1234567890",
    "swift": "CCEYLKLX"
  }
]
```

### 6.3 API response shape (`GET /api/branding`)

```json
{
  "success": true,
  "data": {
    "legalName": "ABC Distributors (Pvt) Ltd",
    "displayName": "ABC Distributors",
    "shortName": "ABC",
    "tagline": "Quality products, island-wide delivery",
    "logoUrl": "/api/branding/logo?v=20260616120000",
    "faviconUrl": "/api/branding/favicon?v=20260616120000",
    "primaryColor": "#1a3a6b",
    "accentColor": "#e8a020",
    "address": {
      "line1": "123 Main Street",
      "line2": "Industrial Zone",
      "city": "Colombo",
      "province": "Western",
      "postalCode": "01000",
      "country": "Sri Lanka",
      "formatted": "123 Main Street, Industrial Zone, Colombo 01000, Sri Lanka"
    },
    "contact": {
      "phonePrimary": "+94 11 234 5678",
      "phoneSecondary": "+94 77 123 4567",
      "email": "sales@abcdistributors.lk",
      "website": "https://abcdistributors.lk"
    },
    "taxId": "VAT-123456789",
    "businessRegistration": "PV-12345",
    "invoiceFooterText": "Thank you for your business.",
    "bankDetails": [],
    "updatedAt": "2026-06-16T12:00:00.000Z"
  }
}
```

---

## 7. API specification

### 7.1 Endpoints

| Method | Path | Auth | Rate limit | Description |
|--------|------|------|------------|-------------|
| `GET` | `/api/branding` | None | Yes (60/min/IP) | Full branding profile for UI and documents |
| `GET` | `/api/branding/logo` | None | Yes | Stream logo binary; `Cache-Control: public, max-age=3600`; `?v=` cache bust |
| `GET` | `/api/branding/favicon` | None | Yes | Stream favicon binary |
| `PATCH` | `/api/branding` | `super_admin` | Standard | Update text fields and colors |
| `POST` | `/api/branding/logo` | `super_admin` | Standard | Multipart `logo` field |
| `POST` | `/api/branding/favicon` | `super_admin` | Standard | Multipart `favicon` field |

### 7.2 `PATCH /api/branding` request body

```json
{
  "legalName": "ABC Distributors (Pvt) Ltd",
  "displayName": "ABC Distributors",
  "shortName": "ABC",
  "tagline": "Quality products, island-wide delivery",
  "primaryColor": "#1a3a6b",
  "accentColor": "#e8a020",
  "addressLine1": "123 Main Street",
  "addressLine2": "Industrial Zone",
  "city": "Colombo",
  "province": "Western",
  "postalCode": "01000",
  "country": "Sri Lanka",
  "phonePrimary": "+94 11 234 5678",
  "phoneSecondary": "+94 77 123 4567",
  "email": "sales@abcdistributors.lk",
  "website": "https://abcdistributors.lk",
  "taxId": "VAT-123456789",
  "businessRegistration": "PV-12345",
  "invoiceFooterText": "Thank you for your business.",
  "bankDetails": []
}
```

### 7.3 Validation rules

| Field | Rules |
|-------|-------|
| `legalName`, `displayName` | Required, 2–200 chars |
| `shortName` | Required, 2–40 chars, alphanumeric + spaces |
| `primaryColor`, `accentColor` | Required, `#RRGGBB` hex |
| `phonePrimary` | Required, E.164 or local format |
| `email` | Optional, valid email |
| `website` | Optional, valid URL |
| Logo upload | PNG/JPEG/WebP, max 2 MB, max 2000×2000 px |
| Favicon upload | PNG/ICO, max 512 KB, max 256×256 px |

### 7.4 New backend files

```
backend/src/
  migrations/038_super_admin_branding.sql
  services/branding.service.js
  controllers/branding.controller.js
  routes/branding.js
  uploads/branding/          (gitignored)
```

### 7.5 `branding.service.js` responsibilities

| Function | Purpose |
|----------|---------|
| `getBranding()` | Load from cache or DB; format API response |
| `getBrandingForDocuments()` | Flat map for PDF/HTML template substitution |
| `getLogoDataUri()` | Base64 data URI for Puppeteer (moved from invoicePdf) |
| `getLogoFilePath()` | Absolute path for Excel image embedding |
| `updateBranding(data, userId)` | PATCH handler; invalidate cache |
| `saveLogo(file, userId)` | Validate + write file; update `logo_path` |
| `invalidateBrandingCache()` | Called after any write |

---

## 8. Super admin UI specification

### 8.1 Page: `CompanyBranding.jsx`

**Route:** `/super-admin/branding`  
**Permission:** `company_branding` (fallback role: `super_admin`)  
**Layout:** Standard sidebar `Layout` (shows company branding in sidebar once saved)

### 8.2 Form layout (sections)

```
┌─────────────────────────────────────────────────────────┐
│  Company Branding                          [Save] [Reset]│
├─────────────────────────────────────────────────────────┤
│  1. IDENTITY                                             │
│     Legal name *          [________________________]     │
│     Display name *        [________________________]     │
│     Short name *          [____]  (receipts, compact)    │
│     Tagline               [________________________]     │
├─────────────────────────────────────────────────────────┤
│  2. LOGO                                                 │
│     Current: [preview]    Upload: [Choose file]          │
│     Recommended: PNG, transparent, 400×400, max 2MB    │
├─────────────────────────────────────────────────────────┤
│  3. CONTACT                                              │
│     Phone primary *       [________________________]     │
│     Phone secondary       [________________________]     │
│     Email                 [________________________]     │
│     Website               [________________________]     │
├─────────────────────────────────────────────────────────┤
│  4. ADDRESS                                              │
│     Line 1 *              [________________________]     │
│     Line 2                [________________________]     │
│     City *    Province    [________] [________]          │
│     Postal    Country *   [________] [________]          │
├─────────────────────────────────────────────────────────┤
│  5. TAX & REGISTRATION                                   │
│     Tax / VAT ID          [________________________]     │
│     Business registration [________________________]     │
├─────────────────────────────────────────────────────────┤
│  6. THEME                                                │
│     Primary color *  [#1a3a6b] [■ preview]               │
│     Accent color *   [#e8a020] [■ preview]               │
│     Live preview: [mini login card mockup]               │
├─────────────────────────────────────────────────────────┤
│  7. INVOICE FOOTER                                       │
│     Footer text           [________________________]     │
│     Bank accounts         [+ Add bank]                   │
│       Bank | Branch | Account name | Number | SWIFT      │
├─────────────────────────────────────────────────────────┤
│  Powered by Niolla Distributed Engine (NDE)              │
└─────────────────────────────────────────────────────────┘
```

### 8.3 UX behaviors

| Behavior | Detail |
|----------|--------|
| Save | `PATCH /api/branding` then `POST /api/branding/logo` if file selected; toast success; call `refreshBranding()` |
| Reset | Confirm dialog; restore to NDE defaults from `DEFAULT_BRANDING` constant |
| Live preview | Theme section shows mock login card with selected colors |
| Validation errors | Inline field errors from API 400 response |
| Unsaved changes | `beforeunload` warning if form dirty |

### 8.4 Navigation

In `Layout.jsx`, add nav group **Platform** (visible only if `permissions.includes('company_branding')`):

```
Platform
  └── Company Branding   → /super-admin/branding
```

---

## 9. Frontend branding system

### 9.1 `BrandingContext.jsx`

```javascript
// Pseudocode structure
const BrandingContext = createContext();

export function BrandingProvider({ children }) {
  const [branding, setBranding] = useState(DEFAULT_BRANDING);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    loadBranding(); // GET /api/branding, sessionStorage cache
  }, []);

  function applyBrandingToDocument(b) {
    document.title = b.displayName;
    // Update <link rel="icon">
    document.documentElement.style.setProperty('--brand-primary', b.primaryColor);
    document.documentElement.style.setProperty('--brand-accent', b.accentColor);
  }

  return (
    <BrandingContext.Provider value={{ branding, isLoaded, refreshBranding }}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() { ... }
```

**Provider order in `main.jsx`:**

```
BrandingProvider
  └── ThemeProvider
        └── AuthProvider
              └── App
```

Branding loads **before** auth so login page has company identity.

### 9.2 `CompanyLogo.jsx` (replaces `NdeLogo.jsx`)

| Prop | Default | Purpose |
|------|---------|---------|
| `size` | 38 | Height in px |
| `variant` | `'sidebar'` | `'sidebar'` \| `'login'` \| `'print'` |
| `alt` | from `branding.displayName` | Accessibility |

Export `companyLogoPrintHtml(height)` for inline print HTML generation (replaces `ndeLogoPrintHtml`).

### 9.3 CSS variables (`index.css`)

```css
:root {
  --brand-primary: #1e4d8c;   /* overridden by BrandingContext */
  --brand-accent:  #f59e0b;   /* overridden by BrandingContext */
}
```

Gradually replace hardcoded `#1e4d8c` / `#f59e0b` in non-dashboard components with `var(--brand-primary)` / `var(--brand-accent)`.

---

## 10. Document and output branding matrix

| Output | Generator | Branding fields used |
|--------|-----------|---------------------|
| Invoice PDF | `invoicePdf.service.js` + `invoice.html` | logo, legalName, tagline, address, phones, email, taxId, footer, bankDetails, primaryColor |
| Credit note PDF | `returnPdf.service.js` + `credit-note.html` | logo, legalName, address, taxId (add header block) |
| Exchange note PDF | `exchange-note.html` | Same as credit note |
| Report PDF (generic table) | `reportExport.service.js` | displayName in title; optional logo header row |
| Monthly invoice list PDF | `reports.controller.js` | `{displayName} — Monthly Invoice List` |
| Debtor wise PDF | `reports.controller.js` | `{displayName} — Debtor Wise Outstanding` |
| Pre-orders PDF | `reports.controller.js` | `{displayName} — Pre-Orders Report` |
| Excel inventory reports | `excelBuilder.js` | logo image, displayName, tagline, legalName in metadata |
| Invoice email | `email.service.js` | displayName in subject; logo CID; address in footer |
| Thermal receipt | `escpos.js` | shortName, optional phone |
| Frontend print: Reporting | `Reporting.jsx` | logo, displayName, address, phones |
| Frontend print: DCR | `RepEndOfDay.jsx` | shortName, displayName |
| Frontend print: Invoice confirm | `RepInvoiceConfirm.jsx` | logo, legalName |
| Frontend print: Opening stock | `OpeningStockPrint.jsx` | displayName, tagline |
| Frontend print: Unloadings | `Unloadings.jsx`, `UnloadingDetail.jsx` | displayName |
| WhatsApp share text | `RepInvoiceConfirm.jsx` | shortName |

### 10.1 Invoice template placeholders (extended)

Current `invoice.html` has `{{logoSrc}}`. Add:

| Placeholder | Source field |
|-------------|--------------|
| `{{companyName}}` | `legal_name` |
| `{{displayName}}` | `display_name` |
| `{{tagline}}` | `tagline` |
| `{{contactBlock}}` | phones + email rendered HTML |
| `{{addressBlock}}` | formatted address HTML |
| `{{taxId}}` | `tax_id` |
| `{{footerText}}` | `invoice_footer_text` |
| `{{bankDetailsBlock}}` | bank_details rendered HTML |
| `{{primaryColor}}` | CSS injection for header gradient |

---

## 11. Offline / field sales (PWA) integration

### 11.1 Why offline matters

Sales reps create invoices and print thermal receipts **without network**. Branding must be available from IndexedDB, not only from live API.

### 11.2 Changes

| File | Change |
|------|--------|
| `frontend/src/offline/db.js` | Add `branding` table: `key='profile'`, `data`, `updatedAt` |
| `frontend/src/offline/repBootstrap.js` | `syncRepPackage()` fetches and stores branding |
| `backend/src/services/syncPull.service.js` | Include `branding` delta when `updated_at > since` |
| `frontend/src/offline/syncPull.js` | Merge branding delta into IndexedDB |
| `frontend/src/offline/syncWorker.js` | On branding change: update CSS variables |
| `frontend/src/services/escpos.js` | Read `shortName` from offline branding store fallback |
| `frontend/src/sw.js` | Push notification: `data.title \|\| cachedBranding.shortName` |

### 11.3 Sync pull branding payload

```json
{
  "branding": {
    "updatedAt": "2026-06-16T12:00:00.000Z",
    "profile": { /* same shape as GET /api/branding data */ }
  }
}
```

### 11.4 Offline logo strategy

- Store logo as **base64 in IndexedDB** during bootstrap (small, ~50–200 KB)
- `CompanyLogo` offline: `src={branding.logoDataUri || branding.logoUrl}`
- On branding update pull: replace base64 blob

---

## 12. Complete file change inventory

### 12.1 New files (12)

| File | Purpose |
|------|---------|
| `backend/src/migrations/038_super_admin_branding.sql` | Schema + default row |
| `backend/src/services/branding.service.js` | Core branding logic |
| `backend/src/controllers/branding.controller.js` | HTTP handlers |
| `backend/src/routes/branding.js` | Route definitions |
| `frontend/src/context/BrandingContext.jsx` | React branding state |
| `frontend/src/pages/CompanyBranding.jsx` | Super admin form |
| `frontend/src/components/CompanyLogo.jsx` | Dynamic logo component |
| `frontend/src/services/brandingApi.js` | API client |
| `backend/src/__tests__/branding.service.test.js` | Unit tests |
| `backend/src/__tests__/branding.routes.test.js` | Integration tests |
| `frontend/src/context/BrandingContext.test.jsx` | Frontend unit tests |
| `docs/white-label-branding-implementation-plan.md` | This document |

### 12.2 Modified files (28)

| File | Change summary |
|------|----------------|
| `backend/src/app.js` | Mount `/api/branding` routes |
| `backend/src/utils/permissions.js` | Add `company_branding` module + `super_admin` role defaults |
| `backend/src/scripts/seed.js` | Seed super_admin user from env |
| `backend/src/services/invoicePdf.service.js` | Use branding.service for logo + template vars |
| `backend/src/templates/invoice.html` | Parameterize all company text |
| `backend/src/templates/credit-note.html` | Add branded header block |
| `backend/src/templates/exchange-note.html` | Add branded header block |
| `backend/src/services/returnPdf.service.js` | Inject branding into credit/exchange PDFs |
| `backend/src/utils/excelBuilder.js` | Dynamic logo + company names |
| `backend/src/services/email.service.js` | Dynamic subject/body/logo |
| `backend/src/controllers/reports.controller.js` | Dynamic PDF titles |
| `backend/src/services/reportExport.service.js` | Optional branded PDF header |
| `backend/src/services/syncPull.service.js` | Include branding in pull response |
| `frontend/src/main.jsx` | Wrap with BrandingProvider |
| `frontend/src/App.jsx` | Add `/super-admin/branding` route |
| `frontend/src/components/Layout.jsx` | Platform nav + company sidebar branding |
| `frontend/src/config/branding.js` | Rename to `DEFAULT_BRANDING` export |
| `frontend/src/pages/Login.jsx` | useBranding + CompanyLogo |
| `frontend/src/pages/LockScreen.jsx` | useBranding + CompanyLogo |
| `frontend/src/pages/Reporting.jsx` | Replace all NDE print strings |
| `frontend/src/pages/RepEndOfDay.jsx` | Branded DCR headers |
| `frontend/src/pages/RepInvoiceConfirm.jsx` | Branded print + WhatsApp |
| `frontend/src/pages/OpeningStockPrint.jsx` | Branded header |
| `frontend/src/pages/Unloadings.jsx` | Branded print HTML |
| `frontend/src/pages/UnloadingDetail.jsx` | Branded print HTML |
| `frontend/src/services/escpos.js` | Dynamic shortName |
| `frontend/src/sw.js` | Dynamic push title/icon |
| `frontend/src/offline/db.js` | Branding table |
| `frontend/src/offline/repBootstrap.js` | Store branding on bootstrap |
| `frontend/src/offline/syncPull.js` | Merge branding delta |
| `docker-compose.yml` | Volume mount `uploads/branding` |

### 12.3 Deleted / deprecated files (1)

| File | Action |
|------|--------|
| `frontend/src/components/NdeLogo.jsx` | Replace with `CompanyLogo.jsx`; update all imports |

---

## 13. Security and compliance

| Concern | Mitigation |
|---------|------------|
| Unauthorized branding change | `PATCH` and upload endpoints require `super_admin` JWT |
| Logo upload attacks | MIME whitelist, size cap, dimension cap, no SVG scripts, store outside web root |
| Path traversal on logo serve | Serve only from `uploads/branding/` with fixed filename mapping |
| Public branding endpoint abuse | Rate limit 60 req/min/IP on `GET /api/branding` |
| Sensitive data in profile | No passwords, API keys, or internal URLs in `company_profile` |
| Admin impersonation | `super_admin` seed credentials from env only; force password change on first login (future) |
| EXIF metadata in uploads | Strip EXIF on save (privacy) |
| CSRF | JWT bearer auth on write endpoints (existing pattern) |

---

## 14. Deployment and operations

### 14.1 Environment variables (add to `.env.example`)

```env
# Super admin bootstrap (set on first deploy, rotate after setup)
SUPER_ADMIN_USERNAME=superadmin
SUPER_ADMIN_PASSWORD=          # required on first seed; min 12 chars

# Existing
CLIENT_URL=https://your-instance.example.com
```

### 14.2 Docker volume

```yaml
# docker-compose.yml — api service
volumes:
  - branding_uploads:/app/uploads/branding

volumes:
  branding_uploads:
```

### 14.3 New instance onboarding checklist

1. Deploy NDE instance for customer
2. Run migrations (`npm run migrate`)
3. Run seed with `SUPER_ADMIN_*` env vars
4. Log in as super admin
5. Open **Company Branding** → fill all fields → upload logo → Save
6. Verify: login page, sample invoice PDF, rep thermal print
7. Create company `admin` user; hand off credentials
8. Rotate super admin password

### 14.4 Backup scope

Ensure backup container includes:
- PostgreSQL dump (`company_profile` table)
- `uploads/branding/` directory

---

## 15. Testing strategy

### 15.1 Unit tests

| Test file | Cases |
|-----------|-------|
| `branding.service.test.js` | Default profile load; cache hit; `getLogoDataUri` fallback; `updateBranding` validation; formatted address builder |
| `BrandingContext.test.jsx` | Loads API; applies CSS vars; falls back to DEFAULT_BRANDING on error |
| `CompanyLogo.test.jsx` | Renders API URL; renders offline base64 |

### 15.2 Integration tests

| Test | Expected |
|------|----------|
| `GET /api/branding` no auth | 200 + profile JSON |
| `PATCH /api/branding` as admin | 403 Forbidden |
| `PATCH /api/branding` as super_admin | 200 + updated fields |
| `POST /api/branding/logo` invalid MIME | 400 |
| Invoice PDF after profile update | Contains new `legal_name` text |
| Excel export after profile update | Header cell = new `display_name` |

### 15.3 E2E test (Playwright)

```
1. Login as super_admin
2. Navigate to /super-admin/branding
3. Set displayName = "Test Corp"
4. Upload test-logo.png
5. Save
6. Logout
7. Assert login page shows "Test Corp" and test-logo.png
8. Login as sales_rep
9. Create invoice → download PDF → assert "Test Corp" in PDF text
```

### 15.4 Manual QA checklist

- [ ] Login page branding
- [ ] Lock screen branding
- [ ] Sidebar logo and name (warehouse, accountant, rep)
- [ ] Admin dashboard still shows NDE
- [ ] Invoice PDF header/footer
- [ ] Credit note PDF header
- [ ] Excel stock report header
- [ ] Reporting print preview
- [ ] Rep DCR print
- [ ] Thermal receipt (Bluetooth)
- [ ] Invoice email subject and body
- [ ] Offline: rep sees branding after bootstrap without network
- [ ] Push notification icon after branding change

---

## 16. Implementation sprints and acceptance criteria

### Sprint 1 — Backend foundation (3 days)

**Tasks:**
- Migration `038_super_admin_branding.sql`
- `branding.service.js`, controller, routes
- Permission updates + super_admin seed
- Unit + integration tests for API

**Acceptance criteria:**
- `GET /api/branding` returns default NDE profile
- `PATCH /api/branding` works for super_admin only
- Logo upload stores file and updates `logo_path`

---

### Sprint 2 — Super admin UI + frontend core (3 days)

**Tasks:**
- `CompanyBranding.jsx` form
- `BrandingContext` + `CompanyLogo`
- Login, LockScreen, Layout updates
- Route + nav for super admin

**Acceptance criteria:**
- Super admin can save company details via UI
- Login page reflects saved branding immediately
- Admin dashboard unchanged (still NDE)

---

### Sprint 3 — Documents and outputs (3 days)

**Tasks:**
- Invoice, credit note, exchange note templates
- excelBuilder, email.service, reports.controller
- Reporting.jsx, RepEndOfDay, RepInvoiceConfirm print sections
- escpos.js thermal header

**Acceptance criteria:**
- Downloaded invoice PDF shows company logo and legal name
- Excel report header shows company name
- Email subject uses company display name

---

### Sprint 4 — Offline sync + QA sweep (3 days)

**Tasks:**
- IndexedDB branding store
- syncPull branding delta
- sw.js push notification update
- Full grep sweep for remaining hardcoded NDE strings
- E2E test

**Acceptance criteria:**
- Rep offline invoice print shows company short name
- Zero unintended NDE strings outside admin dashboard
- All automated tests pass

---

## 17. Risks and mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Missed hardcoded NDE string | Wrong branding on one screen | Grep audit + ESLint rule banning `"NDE"` in new code outside dashboard |
| Large logo breaks PDF layout | Ugly invoices | Max dimensions validation; CSS `object-fit: contain` |
| Offline reps on old branding | Stale prints until sync | Version branding in pull; force refresh on `updatedAt` change |
| Super admin password leaked | Unauthorized rebranding | Env-only seed; document rotation; audit `updated_by` |
| Puppeteer logo load failure in Docker | Missing logo in PDF | Base64 embed via `getLogoDataUri()` (already used) |
| Color contrast accessibility | Unreadable UI with bad colors | WCAG contrast warning in theme picker (non-blocking) |

---

## 18. Out of scope (future phases)

| Feature | Notes |
|---------|-------|
| Multi-tenant SaaS | Many companies in one database with `tenant_id` |
| Customer self-service portal | Shops logging in to view invoices |
| Per-role branding | Different branding per sales_rep vs admin |
| Admin dashboard white-labeling | Explicitly excluded per requirement |
| Custom domain per company | DNS/routing infrastructure |
| Multiple company profiles per instance | Only singleton `id=1` in this phase |
| Branding history / rollback | Audit log only (`updated_at`, `updated_by`) |

---

## Appendix A — Default branding values

These are used for migration seed and `DEFAULT_BRANDING` fallback:

| Field | Default value |
|-------|---------------|
| `legal_name` | Niolla Distributed Engine (NDE) |
| `display_name` | NDE |
| `short_name` | NDE |
| `tagline` | Niolla Distributed Engine |
| `primary_color` | `#1e4d8c` |
| `accent_color` | `#f59e0b` |
| `logo_path` | null (falls back to `/nde.png`) |
| `country` | Sri Lanka |

---

## Appendix B — Branding field usage map

| Field | Login | Sidebar | Invoice PDF | Excel | Email | Thermal | Reports print |
|-------|-------|---------|-------------|-------|-------|---------|---------------|
| `display_name` | ✓ | ✓ | | ✓ | ✓ subject | | ✓ |
| `legal_name` | | | ✓ | ✓ metadata | ✓ body | | |
| `short_name` | | | | | | ✓ | ✓ DCR |
| `tagline` | ✓ | ✓ | ✓ | ✓ | | | ✓ |
| `logo` | ✓ | ✓ | ✓ | ✓ | ✓ | | ✓ |
| `address` | | | ✓ | | ✓ | | ✓ |
| `phone_primary` | | | ✓ | | ✓ | ✓ | ✓ |
| `email` | | | ✓ | | ✓ | | |
| `tax_id` | | | ✓ | | | | |
| `primary_color` | ✓ | ✓ | ✓ CSS | | | | ✓ |
| `accent_color` | ✓ | ✓ | ✓ CSS | | | | ✓ |
| `invoice_footer_text` | | | ✓ | | | | |
| `bank_details` | | | ✓ | | | | |

---

*End of document. Approve this plan to begin Sprint 1 implementation.*
