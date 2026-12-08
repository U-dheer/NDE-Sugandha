# UAT — Day 12 (Dashboard, UAT pack, Security hardening)

Use this document for acceptance testing before go-live sign-off. **Deployment** is out of scope (handled separately).

---

## 1. Role × area matrix

| Area | admin | warehouse | sales_rep | agent | accountant |
|------|:-----:|:---------:|:---------:|:-----:|:----------:|
| Login / session refresh | Y | Y | Y | Y | Y |
| Dashboard — Key indicators (KPI) | Y | Y | Y | Y | Y |
| Dashboard — scope (sales/finance vs territory) | Full | Ops-focused | Route-scoped | Route-scoped | Full finance |
| Reporting | Y | Partial tabs | Y | Y | Y |
| GRN / PO (draft counts on dashboard) | Y | Y | — | — | — |
| Import (Excel) | Y | — | — | — | — |
| Notifications (bell) | Y | Y | Y | Y | Y |
| Stock alerts / inventory | Y | Y | View | View | View |

**Y** = should be tested for that role; **—** = not applicable or no access.

---

## 2. Smoke scenarios

Execute in order where possible. Record **Pass / Fail** and notes in section 4.

### A. Authentication

| Step | Action | Expected |
|------|--------|----------|
| A1 | Valid login | Redirect to dashboard; token stored; no console auth errors |
| A2 | Invalid password | 401/403; user-friendly message; no stack trace in UI |
| A3 | Session refresh (idle ~15m+, or trigger refresh) | Session continues or re-login prompted without data corruption |

### B. Dashboard (`/dashboard`)

| Step | Action | Expected |
|------|--------|----------|
| B1 | Open dashboard as **admin** | **Key indicators** card shows as-of date; MTD/WTD sales; outstanding AR; unread count; draft GRNs; approved POs where applicable |
| B2 | Open as **sales_rep** (with routes) | Sales KPIs reflect **territory** (shops linked to routes); no other reps’ data visible in numbers |
| B3 | Open as **warehouse** | Draft GRN count, approved PO count; inventory-friendly stats; finance KPIs may be absent or limited per product |
| B4 | Click KPI links (Sales → Reporting, GRN → `/grn`, etc.) | Navigation works; pages load |

### C. Reporting

| Step | Action | Expected |
|------|--------|----------|
| C1 | Reporting → Sales; set date range; load | Data loads; totals plausible |
| C2 | Switch tabs (role-allowed) | No forbidden tabs; no 403 loops |

### D. Notifications

| Step | Action | Expected |
|------|--------|----------|
| D1 | Bell badge matches unread count on dashboard KPI | Consistent |
| D2 | Mark one read / mark all read | Count decreases; persists after refresh |

### E. Import (admin only)

| Step | Action | Expected |
|------|--------|----------|
| E1 | Import → validate sample sheet | Row errors returned; `recommendReview` if >20% bad rows |
| E2 | Partial commit | Valid rows imported; log + CSV for errors |

### F. Security (Day 12 hardening)

| Step | Action | Expected |
|------|--------|----------|
| F1 | Rapid repeated **login** failures (same IP) | Rate limit eventually; lockout message; recover after window |
| F2 | Normal API use after login | No false positives from global `/api` limiter on typical flows |
| F3 | Production build / `NODE_ENV=production` | API errors return generic message; **no** stack traces in JSON responses |

---

## 3. Regression (critical flows)

| # | Flow | Roles |
|---|------|-------|
| 1 | Create PO → approve → create draft GRN → approve GRN | admin / warehouse |
| 2 | Sales reference → invoice generation | sales_rep / relevant |
| 3 | Customer credit / overdue display | accountant / admin |
| 4 | Stock adjustment / transfer | admin / warehouse |

---

## 4. Sign-off

| Name | Role | Date | Pass/Fail | Notes |
|------|------|------|-----------|-------|
| | | | | |
| | | | | |

**Product owner / Project lead:** ______________________ Date: __________

---

## 5. How to run quickly

1. Seed or use a **non-production** database with realistic routes and users per role.
2. Log in **once per role** and complete sections A–D at minimum.
3. Admin: add E; run F in staging with production-like env for `NODE_ENV` and `CLIENT_URL`.
