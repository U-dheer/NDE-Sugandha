# ERP Feature Audit Report

**Project:** Siyal Foods ERP  
**Audit Date:** 2026-04-24  
**Method:** Deep code verification across frontend pages/routes, backend routes/controllers/services, and migrations.

---

## Overall Status

- **Implemented:** 11
- **Partial:** 3
- **Missing:** 1

Core ERP distribution workflow is mostly implemented end-to-end. Main gaps are a missing dedicated Messages module and some role/visibility mismatches.

---

## Feature-by-Feature Status

### Implemented

- Marketing store + stock batches
- Agent + Sales Rep management
- Route management
- Customer with credit limit
- Invoice create/edit/cancel
- Loading sheet + rep loading
- Unloading + return to marketing
- Return note + credit/exchange
- Credit recovery / PDC tracking
- Next visit scheduling
- Notifications

### Partial

- Orders module (as a separate sales-order domain)
  - Current flow uses **Sales References -> Invoices**.
- Strict admin-only credit limit increase
  - Admin daily credit override exists, but `sales_rep` can patch shop in current route permissions.
- Customer module visibility in main app
  - Customer APIs/pages exist, but main router/navigation emphasizes Shops and does not expose Customers as a primary route.

### Missing

- Messages module
  - No dedicated messaging/chat module found; only system notifications are present.

---

## Key Mismatches Found

- **Returns access for `agent` role:** returns route role list excludes `agent`, while business matrix/document expectations suggest agent return creation should be possible.
- **Shop update role scope:** `shops` patch endpoint currently allows `sales_rep`; may conflict with strict admin-controlled limit policies.
- **Customers screen discoverability:** customer page exists in code but is not wired into main app route map/sidebar for normal usage.

---

## Scope of Audit

Verified against current codebase in:

- `frontend/src/App.jsx`
- `frontend/src/components/Layout.jsx`
- `frontend/src/components/NotificationBell.jsx`
- `backend/src/app.js`
- `backend/src/routes/*`
- `backend/src/controllers/*` (feature-specific controllers)
- `backend/src/services/*` (credit, invoice generation, returns, loading/unloading logic)
- `backend/src/migrations/018_rep_stock.sql` (and related migration-linked behavior)

---

## Final Conclusion

The system already contains most functions shown in your provided sheet.  
Current risk is not lack of core modules, but **alignment issues in permissions and module separation** (especially Messages and strict admin controls).
