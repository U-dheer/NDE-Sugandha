# Phase 5 — Warehouse offline QA checklist

## Prerequisites

- Backend running (`npm run dev` in `backend/`)
- Frontend built or `npm run dev` in `frontend/`
- `VITE_OFFLINE_WAREHOUSE_ENABLED` not set to `false` (defaults on)
- Users: `warehouse` or `admin` for warehouse flows; `fieldrep` for rep regression

## 5a — Loading sheet read offline

1. Log in as **warehouse** or **admin**.
2. **Refresh data** on Loading Sheets (stale banner) while online.
3. Open a loading sheet detail — note rep, lines, marketing qty.
4. DevTools → **Offline**.
5. Reload **Loading Sheets** list and open the same sheet — data visible.
6. **Approve** on detail should be disabled / show error when offline.
7. Go online — another user approves a sheet — **Push now** or reconnect — status updates via pull.

## 5b — Unloading capture offline

1. Warehouse online → open **New Unloading** → select **Field Sales Rep** (stock loads).
2. Enter return counts → **Save** (creates draft on server if online).
3. Offline → create another unloading (or edit draft counts on existing).
4. Online → **Push now** on sync status — draft appears in **Unloadings** list.
5. **Approve** unloading online — stock returns to finished goods.

## 5c — GRN offline

1. Ensure an **approved PO** exists.
2. Warehouse online → **GRN** → create draft (or bootstrap approved POs first).
3. Offline → create GRN against cached PO + products.
4. Online → sync → draft visible in GRN list.
5. **Approve** GRN online — raw material stock increases.

## Regression — Rep (Phase 3–4)

1. Log in as **fieldrep** — invoice, routes, push/pull unchanged.
2. Set `VITE_OFFLINE_WAREHOUSE_ENABLED=false` — warehouse pages use API-only (no Dexie cache for warehouse datasets).

## API smoke (warehouse token)

```powershell
$login = Invoke-RestMethod -Uri "http://localhost:5000/api/auth/login" -Method POST -ContentType "application/json" -Body '{"username":"admin","password":"Admin@Vdrex2026!"}'
$h = @{ Authorization = "Bearer $($login.accessToken)" }
Invoke-RestMethod -Uri "http://localhost:5000/api/sync/pull" -Headers $h
# Warehouse user should get loadingSheets / purchaseOrders in changes when using warehouse role
```
