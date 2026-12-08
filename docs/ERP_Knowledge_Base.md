# Vdrex Lanka ERP — Complete Knowledge Base
**System:** Vdrex Lanka ERP · Siyal Foods  
**Version:** 12-Day Build (2026)  
**Audience:** All users — administrators, warehouse staff, sales reps, agents, accountants

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [User Roles & Permissions](#2-user-roles--permissions)
3. [Login Page](#3-login-page)
4. [Navigation & Layout](#4-navigation--layout)
5. [Dashboard (Home)](#5-dashboard-home)
6. [Reporting](#6-reporting)
7. [Distribution Expenses](#7-distribution-expenses)
8. [Data Import](#8-data-import)
9. [Suppliers](#9-suppliers)
10. [Purchase Orders](#10-purchase-orders)
11. [Goods Received Notes (GRN)](#11-goods-received-notes-grn)
12. [Return to Supplier (RTS)](#12-return-to-supplier-rts)
13. [Stock Batches (Inventory)](#13-stock-batches-inventory)
14. [Stock Adjustments](#14-stock-adjustments)
15. [Stock Alerts](#15-stock-alerts)
16. [Stock Reports](#16-stock-reports)
17. [Bill of Materials (BOM)](#17-bill-of-materials-bom)
18. [Production Orders](#18-production-orders)
19. [Material Issue Notes (MIN)](#19-material-issue-notes-min)
20. [Stock Transfers (STN)](#20-stock-transfers-stn)
21. [Customers](#21-customers)
22. [Customer Detail](#22-customer-detail)
23. [Customer Categories](#23-customer-categories)
24. [Salespersons](#24-salespersons)
25. [Sales Routes](#25-sales-routes)
26. [Shops](#26-shops)
27. [Loading Sheets](#27-loading-sheets)
28. [Unloadings](#28-unloadings)
29. [Sales References](#29-sales-references)
30. [Invoices](#30-invoices)
31. [Invoice Detail](#31-invoice-detail)
32. [Customer Returns](#32-customer-returns)
33. [Notifications](#33-notifications)
34. [System Settings & Credit Configuration](#34-system-settings--credit-configuration)
35. [Business Workflows — End to End](#35-business-workflows--end-to-end)
36. [Glossary](#36-glossary)

---

## 1. System Overview

Vdrex Lanka ERP is a web-based Enterprise Resource Planning system built for **Siyal Foods**, a food manufacturing and distribution company. It covers the full business cycle from raw material procurement through production, finished goods inventory, and sales distribution to retail shops.

### What the system manages

| Domain | Description |
|---|---|
| **Procurement** | Supplier management, Purchase Orders, Goods Received Notes, Supplier Returns |
| **Inventory** | FIFO batch stock tracking across three store types, alerts, adjustments |
| **Production** | Bill of Materials, Production Orders, Material Issue Notes, FG stock updates |
| **Sales & Distribution** | Customer credit management, Salesperson routing, Loading/Unloading, Invoicing |
| **Finance** | Invoice settlements, Post-dated cheques, Credit notes, Exchange notes |
| **Reporting** | Sales, Rep performance, Inventory status, Credit/PDC, Production efficiency |
| **Operations** | Distribution expense tracking, Excel bulk import, Smart notifications |

### Technology Notes for Administrators
- Runs in a web browser — no software to install on workstations
- Mobile responsive — can be used on smartphones and tablets
- All data is stored in a central PostgreSQL database on the server
- Supports dark mode and light mode (toggle in the top bar)

---

## 2. User Roles & Permissions

The system has five roles. Each user is assigned exactly one role at account creation.

| Role | Label | Description |
|---|---|---|
| `admin` | Administrator | Full access to all modules and all actions including approvals, cancellations, user management, system settings |
| `warehouse` | Warehouse Staff | Manages stock receiving (GRN), stock adjustments, loading/unloading approvals, production material issues |
| `sales_rep` | Sales Representative | Creates sales references and invoices for their assigned routes, views own performance |
| `agent` | Sales Agent | Same as Sales Rep — territory-scoped sales and visit tracking |
| `accountant` | Accountant | Views financial reports, manages invoice settlements, handles customer returns approval |

### Permission Matrix by Module

| Module | admin | warehouse | sales_rep | agent | accountant |
|---|---|---|---|---|---|
| Dashboard | Full | Warehouse KPIs | Territory KPIs | Territory KPIs | Finance KPIs |
| Suppliers | Full CRUD | View | — | — | View |
| Purchase Orders | Full | Approve | — | — | View |
| GRN | Full | Full | — | — | View |
| RTS | Full | Approve | — | — | View |
| Stock Batches | Full | Full | View | View | View |
| Stock Adjustments | Full | Full | — | — | View |
| Stock Alerts | View | View | — | — | — |
| Stock Reports | Full | Full | — | — | Full |
| BOM | Full | View | — | — | — |
| Production Orders | Full | Full | — | — | — |
| Material Issue Notes | Full | Full | — | — | — |
| Stock Transfers | Full | Full | — | — | — |
| Customers | Full CRUD | View | Own territory | Own territory | Full |
| Customer Categories | Full CRUD | View | View | View | View |
| Salespersons | Full | — | View own | View own | View |
| Sales Routes | Full | — | View own | View own | View |
| Shops | Full | — | Own route | Own route | View |
| Loading Sheets | Full | Approve | Create (own) | Create (own) | View |
| Unloadings | Full | Approve | Create (own) | Create (own) | View |
| Sales References | Full | — | Create (own) | Create (own) | View |
| Invoices | Full | — | Own | Own | Full |
| Customer Returns | Full | — | Create | Create | Approve |
| Reporting | Full | Inventory only | Sales (own) | Sales (own) | Full |
| Distribution Expenses | Full | — | Create (own) | Create (own) | View |
| Import | Full | — | — | — | — |
| Notifications | Own | Own | Own | Own | Own |

---

## 3. Login Page

**URL:** `/login`  
**Access:** Public (no authentication required)

### Purpose
The entry point to the system. Authenticates users and issues a session token valid for the configured session timeout period.

### Fields

| Field | Type | Description |
|---|---|---|
| **Username** | Text input | The user's unique login name. Case-insensitive. Auto-focused on page load. |
| **Password** | Password input | The user's password. Hidden by default. |

### Buttons

| Button | Action |
|---|---|
| **Show / Hide** | (small button inside password field) Toggles password visibility between masked `●●●●` and plain text |
| **Sign In** | Submits the login form. Displays a spinner while authenticating. On success, redirects to the Dashboard. On failure, shows an error message below. |

### Error Handling
- If the username or password field is empty: shows *"Please enter your username and password."*
- If credentials are wrong: shows the server error message (e.g., *"Invalid credentials"*)
- The login button is disabled and shows a spinner while the request is in progress

### Security
- Login attempts are rate-limited to **40 failed attempts per 15 minutes** per IP address
- On success, a JWT access token and refresh token are issued
- Sessions expire after the configured timeout (default: 30 minutes of inactivity)

---

## 4. Navigation & Layout

### Sidebar

The sidebar is fixed on the left side of the screen on desktop (width: 252px). On mobile it slides in from the left when the hamburger menu button is tapped.

#### Logo Area
Displays the **Vdrex ERP** brand name and **Siyal Foods** subtitle.

#### Navigation Sections
The sidebar groups pages into five sections:

| Section | Pages |
|---|---|
| **Overview** | Dashboard, Reporting, Distribution Expenses, Import (admin only) |
| **Procurement** | Suppliers, Purchase Orders, GRN, Return to Supplier |
| **Inventory** | Stock Batches, Adjustments, Alerts, Reports |
| **Production** | Bill of Materials, Production Orders, Material Issue Notes, Stock Transfers |
| **Sales & Distribution** | Customers, Customer Categories, Salespersons, Sales Routes, Shops, Loading Sheets, Unloadings, Sales References, Invoices, Customer Returns |

- The **active page** is highlighted with a gold left-border accent and gold text
- Pages restricted to certain roles are hidden from other roles automatically (e.g., Import is only shown to `admin`)

#### User Card (Sidebar Footer)
Shows the logged-in user's:
- **Initials** (first letters of first and last name) — displayed in a circular avatar
- **Full name**
- **Role label** (e.g., "Administrator", "Warehouse Staff")
- **Sign out button** — logs out and redirects to `/login`

### Top Bar (Topbar)

A sticky header at the top of the content area that remains visible while scrolling.

| Element | Description |
|---|---|
| **Hamburger menu button** | Mobile only — toggles the sidebar open/closed |
| **Page title** | Displays the current page name (e.g., "Dashboard", "Invoices") |
| **Theme toggle** | Switches between Dark mode (🌙) and Light mode (☀) — preference is saved in the browser |
| **Notification bell** | Shows unread notification count badge; opens notification dropdown on click |

### Theme Toggle
- **Dark mode** — Deep navy background, gold accent color. Best for low-light environments.
- **Light mode** — Clean white/gray background, same gold accent. Best for bright environments.
- The chosen theme is saved in `localStorage` and remembered between sessions.

### Notification Bell
- Badge shows count of unread notifications (e.g., `3`, or `99+` for large numbers)
- Clicking the bell opens a dropdown panel
- Panel shows the 30 most recent notifications with title, body, and timestamp
- Each notification has a **Mark read** button
- **Mark all read** button at the top of the panel marks all as read at once
- Clicking a notification that links to a specific record navigates to that page
- Count is refreshed every 5 minutes automatically

### Mobile Layout
- On screens narrower than 768px, the sidebar is hidden by default
- A **hamburger button** appears in the topbar to open the sidebar
- A dark overlay appears behind the open sidebar; tapping it closes the sidebar
- The sidebar closes automatically when navigating to a new page
- Drawers (side forms) expand to full-screen width on mobile

---

## 5. Dashboard (Home)

**URL:** `/dashboard`  
**Access:** All authenticated users

### Purpose
Provides a quick overview of the current operational state of the business. The content shown depends on the user's role — a sales rep sees their territory metrics, a warehouse user sees stock metrics, and an admin sees everything.

### Welcome Banner
Displays:
- Today's date (day of week, month, day, year)
- "Welcome back, [First Name] 👋"
- Role label and subtitle
- A green "Operational" status badge

### Key Indicators Panel (Role-scoped KPIs)
Loaded from the server in a single API call. Each indicator is a clickable card that links to the relevant detail page. Shows "As of [today's date]" in the header.

| Indicator | Who sees it | Links to |
|---|---|---|
| **Sales (MTD)** | admin, accountant, sales_rep, agent | Reporting |
| **Sales (WTD)** | admin, accountant, sales_rep, agent | Reporting |
| **Invoices (MTD)** | admin, accountant, sales_rep, agent | Invoices |
| **Outstanding AR** | admin, accountant, sales_rep, agent | Reporting |
| **Unread Notifications** | Everyone | — (badge only) |
| **Draft GRNs** | admin, warehouse | GRN |
| **Approved POs** | admin, warehouse | Purchase Orders |

- For `sales_rep` and `agent`: sales figures are scoped to their assigned routes only
- For `admin` and `accountant`: figures cover the entire business

### Stats Grid (Legacy Counters)
Six or seven quick-count cards loaded from individual API endpoints as fallback:

| Card | Description |
|---|---|
| **Active Suppliers** | Count of registered active suppliers |
| **Approved POs** | Count of POs in "approved" status awaiting GRN |
| **Low Stock Alerts** | Count of products at or below reorder level |
| **Expiry Alerts** | Count of stock batches expiring within 30 days |
| **Active Customers** | Count of active customer records |
| **Overdue (credit)** | Count of customers with overdue outstanding balances |
| **Pending shop visits** | (admin, warehouse, accountant only) Count of shops whose next visit date has passed |

### Quick Access — Module Grid
A grid of all available modules shown as clickable cards with a colored icon, module name, and description. Hovering lifts the card slightly. Clicking navigates to the module.

---

## 6. Reporting

**URL:** `/reporting`  
**Access:** admin (all tabs), accountant (all tabs), sales_rep/agent (Sales tab — own territory), warehouse (Inventory tab only)

### Purpose
A multi-tab analytics hub providing business intelligence across sales performance, inventory health, credit exposure, and production efficiency.

### Common Controls (all tabs)

| Control | Type | Description |
|---|---|---|
| **From** | Date | Start of reporting period |
| **To** | Date | End of reporting period |
| **Load** | Button | Fetches report data for the selected date range |
| **Excel** | Button | Downloads the current report as an `.xlsx` spreadsheet |
| **PDF** | Button | Downloads the current report as a formatted PDF |

---

### Tab 1 — Sales

**Additional Filter:**
- **Group by** (select): `Day` / `Month` / `Year` — controls how sales periods are broken down

**Summary Metrics (displayed above the table):**
- **Avg discount %** — average discount applied across all line items in the period

**Table: Sales by Period**

| Column | Description |
|---|---|
| Period | Day, month, or year depending on Group by |
| Invoices | Number of invoices raised in that period |
| Revenue | Total invoice value (gross) |
| Cash | Cash collected in that period |
| Credit / Partial | Revenue recognised under credit or partial payment |

**Table: Top Products**

| Column | Description |
|---|---|
| Product | Product name |
| Qty | Total units sold |
| Revenue | Total revenue from this product |

---

### Tab 2 — Rep Performance

No additional date filter beyond the global From/To.

**Table: Rep Performance**

| Column | Description |
|---|---|
| Rep | Salesperson name and kind |
| Sales | Total revenue from this rep's territory |
| Invoices | Number of invoices issued |
| Shops visited | Distinct shops that had a sales reference created |
| Portfolio shops | Total shops assigned to this rep's routes |
| Visit % | Shops visited ÷ Portfolio shops × 100 |
| Outstanding | Total unpaid balance on this rep's customer portfolio |
| Returns | Count of approved returns |

---

### Tab 3 — Inventory

**Additional Filter:**
- **Store** (select): `All` / `Raw material` / `Finished goods` / `Marketing`

**Table: Below Reorder Level**

| Column | Description |
|---|---|
| Product | Product name |
| Reorder | Configured reorder level threshold |
| Total qty | Current total quantity across all batches |

**Table: Batch Status**

| Column | Description |
|---|---|
| Product | Product name |
| Batch | Batch number |
| Store | Store type |
| Qty | Available quantity |
| Expiry | Expiry date (blank if not applicable) |
| Band | `red` (≤7 days), `amber` (≤30 days), `ok` (>30 days) |
| Slow 60d | Tick if the batch has had no movement in 60 days |

---

### Tab 4 — Credit & PDC

No additional filters beyond From/To.

**Table: Customers**

| Column | Description |
|---|---|
| Customer | Customer name |
| Limit | Approved credit limit |
| Outstanding | Current open/partial balance |
| PDC pending | Total value of post-dated cheques not yet cleared |
| Available | Credit limit minus outstanding minus PDC pending |
| Overdue flag | ⚠ indicator if any invoice is past due date + grace period |

**Table: Pending PDCs**

| Column | Description |
|---|---|
| Customer | Customer name |
| Cheque # | Cheque reference number |
| Amount | Cheque amount |
| Date | Cheque date |

---

### Tab 5 — Production

Displays the configured **Yield alert threshold %** (set in system settings).

**Table: Production Orders**

| Column | Description |
|---|---|
| Order | Production order number |
| Product | Finished product name |
| Planned | Planned output quantity |
| Actual | Actual output recorded |
| Yield % | Actual ÷ Planned × 100 |
| Wastage | Planned − Actual |
| Completed | Date completed |
| Below threshold | ⚠ indicator if Yield % < alert threshold |

**Table: Yield Trend (by Month)**

| Column | Description |
|---|---|
| Product | Finished product name |
| Month | Calendar month |
| Avg yield | Average yield % for this product in this month |

---

### Tab 6 — Distribution Expenses

No additional filters beyond From/To.

**Table: By Rep**

| Column | Description |
|---|---|
| Rep | Salesperson name |
| Total | Sum of approved expenses |

**Table: By Route**

| Column | Description |
|---|---|
| Route | Route name |
| Total | Sum of approved expenses for this route |

**Table: By Type**

| Column | Description |
|---|---|
| Type | Fuel / Parking / Vehicle maintenance / Other |
| Total | Sum of approved expenses of this type |

---

## 7. Distribution Expenses

**URL:** `/distribution-expenses`  
**Access:** All roles (creation scoped to own routes; admin can see all)

### Purpose
Tracks day-to-day operational expenses incurred during distribution runs, such as fuel, parking, and vehicle maintenance. Expenses require admin approval before being counted in reports.

### Filter Bar

| Control | Type | Options | Description |
|---|---|---|---|
| Status filter | Select | All / Pending / Approved / Rejected / Draft | Filters the list by approval status |

### Expense List Table

| Column | Description |
|---|---|
| Date | Date the expense was incurred |
| Route | Sales route associated with the expense |
| Rep | Salesperson who submitted it |
| Type | Category of expense |
| Amount | Amount in LKR |
| Status | Badge showing current approval status |
| Actions | Approve / Reject buttons (admin, pending only) |

### Create New Expense Form

Accessed via the **New Expense** button (opens a drawer on the right).

| Field | Type | Required | Description |
|---|---|---|---|
| **Route** | Select | Yes | The sales route this expense relates to. Sales reps only see their own routes. |
| **Date** | Date | Yes | The date the expense occurred |
| **Type** | Select | Yes | `Fuel` / `Parking` / `Vehicle maintenance` / `Other` |
| **Amount** | Number (≥ 0) | Yes | Amount in local currency |
| **Notes** | Text | No | Optional reference or description |

#### Drawer Buttons
- **Submit** — creates the expense record (status starts as `pending`)
- **Cancel** (X) — closes the drawer without saving

### Approval Actions (Admin only)

- **Approve** button — marks the expense as approved; it will appear in reports
- **Reject** button — opens an inline confirmation; click again to confirm rejection
- Rejected expenses are kept for audit purposes but excluded from reporting aggregates

---

## 8. Data Import

**URL:** `/import`  
**Access:** `admin` only

### Purpose
Allows administrators to bulk-import data from Excel spreadsheets (`.xlsx` or `.xls`). Supports four data types. The import is a three-step wizard with validation before any data is written to the database.

### Step 1 — Choose Type & Upload File

| Field | Type | Description |
|---|---|---|
| **Import type** | Select | `Customers` / `Products` / `Stock balances` / `Historical invoices` |
| **Excel file** | File input | Upload an `.xlsx` or `.xls` file from your computer |

- After selecting a file, the first 10 rows are shown in a **Preview** table so you can confirm the correct file was chosen
- The column headers from the Excel file are detected automatically for use in Step 2

#### Button
- **Next** — proceeds to the mapping step once a file and type are chosen

---

### Step 2 — Column Mapping

Maps your Excel column headers to the system's required fields.

For each required or optional system field, a **dropdown** lets you select which column in your Excel file corresponds to that field.

#### Customers — Required Fields

| System Field | Description |
|---|---|
| **Name** | Customer's full name (must be unique) |
| **Category ID** | Numeric ID of an existing customer category (either this or Category name) |
| **Category name** | Name of an existing customer category (either this or Category ID) |

#### Customers — Optional Fields

| System Field | Description |
|---|---|
| **Address** | Delivery or billing address |
| **Phone** | Contact phone number |
| **Credit limit** | Maximum credit allowed (defaults to 0 if omitted) |

---

#### Products — Required Fields

| System Field | Description |
|---|---|
| **SKU** | Unique stock-keeping unit code (uppercase, must not already exist) |
| **Name** | Product display name |
| **Unit** | Unit of measure (e.g., kg, pcs, box) |

#### Products — Optional Fields

| System Field | Description |
|---|---|
| **Category** | Product category text |
| **Reorder level** | Quantity threshold for low-stock alerts (defaults to 0) |
| **Finished good Y/N** | Whether this is a finished good (`yes`/`true`/`1`) or raw material |
| **Default selling price** | Default unit price when creating sales references |
| **Active Y/N** | Whether the product is active (defaults to yes) |

---

#### Stock Balances — Required Fields

| System Field | Description |
|---|---|
| **Batch no** | Batch identifier (e.g., `B-2026-001`) |
| **Store type** | `raw_material` / `finished_goods` / `marketing` (abbreviations accepted: `rm`, `fg`, `mkt`) |
| **Qty available** | Opening quantity (must be ≥ 0) |
| **Cost price** | Unit cost price (must be ≥ 0) |

#### Stock Balances — One of these required

| System Field | Description |
|---|---|
| **Product SKU** | Resolves to product by SKU |
| **Product ID** | Resolves to product by numeric ID |

#### Stock Balances — Optional Fields

| System Field | Description |
|---|---|
| **Expiry date** | Expiry date (formats: YYYY-MM-DD or Excel date serial) |

**Note:** If a batch with the same product + batch number + store type already exists, the quantity is **added** to the existing batch (upsert behaviour).

---

#### Historical Invoices — Required Fields

| System Field | Description |
|---|---|
| **Invoice number** | Unique invoice reference (must not already exist in the system) |
| **Invoice date** | Date of the invoice |
| **Total amount** | Full invoice value (must be ≥ 0) |

#### Historical Invoices — One of these required

| System Field | Description |
|---|---|
| **Customer ID** | Resolves customer by numeric ID |
| **Customer name** | Resolves customer by exact name match |

#### Historical Invoices — Optional Fields

| System Field | Description |
|---|---|
| **Balance due** | Unpaid balance (defaults to 0; cannot exceed total amount) |
| **Due date** | Payment due date (defaults to invoice date if blank) |
| **Status** | `open` / `partial` / `paid` (auto-derived from balance if omitted) |
| **Amount paid** | Used with status hint for partial classification |

---

#### Template Management

Save frequently-used column mappings to avoid re-mapping on repeat imports.

| Control | Description |
|---|---|
| **Load saved template** | Select a previously saved mapping template to auto-fill all dropdowns |
| **Save mapping as** | Enter a template name and click **Save mapping** to store the current mapping |
| Saved templates are **per user** — you only see your own templates |

---

### Step 2 Buttons

| Button | Action |
|---|---|
| **Validate** | Runs row-by-row validation without writing to the database. Shows a results table of all errors found. |
| **Partial import** (checkbox) | When checked, the system commits all **valid** rows and skips invalid ones. When unchecked, any validation error aborts the entire import. |
| **Commit** | Writes the data to the database. If validation passes (or partial import is enabled), records are saved. |

---

### Step 3 — Results

Shows the outcome of the import.

| Field | Description |
|---|---|
| **Imported** | Number of rows successfully written |
| **Skipped** | Number of rows not written (either invalid or duplicate) |
| **Errors** | Table of row-level errors with row number, field, and message |
| **Download errors CSV** | Downloads a `.csv` file listing all row errors for correction |

### Validation Rules by Import Type

**Common rules:**
- Duplicate values within the same file are detected (e.g., two rows with the same customer name)
- Referenced entities must exist (e.g., category names, customer names, product SKUs)
- Numeric fields must be ≥ 0
- Required fields must not be empty

**Threshold alert:** If more than 20% of rows have errors, the system shows a **"Recommend Review"** warning suggesting the file should be checked before proceeding.

### Recent Import Logs

Below the wizard, a table shows the last 50 imports for audit purposes.

| Column | Description |
|---|---|
| ID | Sequential log ID |
| Type | Import type |
| File | Original filename uploaded |
| Imported | Number of rows written |
| Skipped | Number of rows skipped |
| When | Timestamp of the import |
| CSV | Link to download the error CSV for that import |

---

## 9. Suppliers

**URL:** `/suppliers`  
**Access:** admin (full), warehouse / accountant (view), others (hidden)

### Purpose
Maintains the master list of suppliers from whom the company purchases raw materials and other goods.

### Filter Bar

| Control | Type | Description |
|---|---|---|
| **Search** | Text | Searches across supplier name, contact person, and phone number. Updates results as you type. |
| **Active only** | Checkbox | When checked, only active (non-deactivated) suppliers are shown |

### Supplier List Table

| Column | Description |
|---|---|
| Supplier Name | Trading name of the supplier |
| Contact Person | Primary contact name at the supplier |
| Phone | Contact phone number |
| Payment Terms | Text description of agreed payment terms (e.g., "30 days net") |
| Status | `Active` (green badge) or `Inactive` (grey badge) |
| Actions | Edit and Deactivate buttons (admin only) |

### New / Edit Supplier Drawer

Opens from the **New Supplier** button (or clicking **Edit** on a row).

| Field | Type | Required | Description |
|---|---|---|---|
| **Supplier Name** | Text | Yes | Full trading name of the supplier |
| **Contact Person** | Text | No | Name of primary contact |
| **Phone** | Text | No | Contact telephone or mobile number |
| **Address** | Text | No | Physical or postal address |
| **Payment Terms** | Text | No | e.g., "30 days net", "Cash on delivery" |

#### Drawer Buttons
- **Save** — creates or updates the supplier record
- **Cancel** (X) — closes the drawer without saving

### Deactivate Button
- Appears on each row (admin only)
- Triggers a confirmation dialog: *"This will remove them from active lists."*
- Deactivated suppliers remain in the database but are excluded from selection dropdowns
- The action is reversible by editing the supplier record

---

## 10. Purchase Orders

**URL:** `/purchase-orders`  
**Access:** admin (full), warehouse (approve), accountant (view)

### Purpose
Creates formal purchase orders sent to suppliers for procurement of raw materials or goods.

### Status Flow

```
Draft → Submitted → Approved → (GRN raised against it)
                ↘ Cancelled
```

| Status | Meaning |
|---|---|
| `draft` | PO created but not yet sent for approval |
| `submitted` | Submitted for management review |
| `approved` | Management approved; warehouse can receive goods against it |
| `cancelled` | PO cancelled; no further action possible |

### Filter Bar

| Control | Type | Options |
|---|---|---|
| **Status** | Select | All / Draft / Submitted / Approved / Cancelled |

### Purchase Order List Table

| Column | Description |
|---|---|
| PO Number | Auto-generated reference (e.g., `PO-2026-001`) |
| Supplier | Supplier name |
| Status | Current status badge |
| Date | Date created |
| Actions | View / Edit / Cancel / Submit / Approve buttons depending on status |

### Create New PO Drawer

Opened by the **New PO** button.

**Header Fields:**

| Field | Type | Required | Description |
|---|---|---|---|
| **Supplier** | Select | Yes | Choose from active suppliers |
| **Notes** | Textarea | No | Internal notes or order instructions |

**Line Items** (one or more required):

| Field | Type | Required | Description |
|---|---|---|---|
| **Product ID** | Text (number) | Yes | Numeric ID of the product to order |
| **Quantity** | Number | Yes | Number of units to order |
| **Est. Unit Cost** | Number | No | Estimated cost per unit for budget purposes |

#### Drawer Buttons
- **Add Item** — appends a new blank line item row
- **Remove** (× per row) — deletes that line item
- **Create PO** — saves the PO in `draft` status

### Status Transition Buttons

| Button | Who can use | Condition | Result |
|---|---|---|---|
| **Submit** | admin, creator | Status is `draft` | Moves to `submitted` |
| **Approve** | admin | Status is `submitted` | Moves to `approved`; GRN can now be raised |
| **Cancel** | admin | Status is `draft` or `submitted` | Moves to `cancelled` |

---

## 11. Goods Received Notes (GRN)

**URL:** `/grn`  
**Access:** admin (full), warehouse (full), accountant (view)

### Purpose
Records the physical receipt of goods from a supplier against an approved Purchase Order. Each GRN creates stock batch entries in the FIFO inventory system.

### Status Flow

```
Draft → Approved (stock is created)
     ↘ (implicit: cancelled if needed)
```

### GRN List Table

| Column | Description |
|---|---|
| GRN Number | Auto-generated reference |
| Supplier | Supplier name from the linked PO |
| PO Number | The approved PO this GRN is against |
| Status | `draft` or `approved` |
| Received Date | Date goods were physically received |
| Actions | View / Approve |

### Create New GRN Drawer

Opened by the **New GRN** button.

**Header Fields:**

| Field | Type | Required | Description |
|---|---|---|---|
| **Approved PO** | Select | Yes | Choose from approved POs that don't yet have a GRN. Populates the PO's expected line items automatically. |
| **Received Date** | Date | Yes | Date the goods arrived at the warehouse |
| **Notes** | Textarea | No | Reference to delivery note, courier, condition notes |

**Received Item Lines** (auto-populated from PO, editable):

| Field | Type | Required | Description |
|---|---|---|---|
| **Product ID** | Text | Yes | Numeric product ID (auto-filled from PO) |
| **Batch No** | Text | No | Batch/lot number from the supplier packaging. Used for traceability. |
| **Qty Received** | Number | Yes | Actual quantity received in this delivery |
| **Qty Damaged** | Number | No | Quantity received but damaged on arrival. Deducted from usable stock. |
| **Cost Price** | Number | Yes | Actual landed unit cost |
| **Expiry Date** | Date | No | Product expiry date from packaging. Drives expiry alerts. |

#### Drawer Buttons
- **Add Item** — adds an extra line (for goods not on the PO)
- **Remove** (× per row) — removes a line item
- **Create GRN** — saves as draft

### Approve GRN Button
- Available on the GRN detail view (warehouse / admin)
- Moves status from `draft` to `approved`
- **On approval**: creates `stock_batches` records in inventory for each line (Qty Received − Qty Damaged = usable qty stored)
- This is irreversible — once approved, the stock is in the system

---

## 12. Return to Supplier (RTS)

**URL:** `/rts`  
**Access:** admin (full), warehouse (approve), accountant (view)

### Purpose
Records goods being sent back to the supplier — due to damage, quality failure, excess stock, or wrong delivery. An RTS reduces inventory accordingly.

### Status Flow

```
Draft → Approved (stock is deducted)
     ↘ (cancelled if needed)
```

### RTS List Table

| Column | Description |
|---|---|
| RTS Number | Auto-generated reference |
| Supplier | Supplier receiving the return |
| GRN Reference | The GRN from which goods are being returned |
| Status | Current status badge |
| Actions | View / Approve |

### Create New RTS Drawer

| Field | Type | Required | Description |
|---|---|---|---|
| **Supplier** | Select | Yes | The supplier to whom goods are being returned |
| **Approved GRN** | Select | Yes | The GRN that received the goods being returned |
| **Return Summary** | Textarea | Yes | Reason for return (e.g., "Damaged pallets", "Overshipment") |

**Return Item Lines:**

| Field | Type | Required | Description |
|---|---|---|---|
| **Stock Batch ID** | Number | Yes | The specific inventory batch being returned |
| **Quantity** | Number | Yes | Quantity to return from this batch |
| **Return Reason** | Text | Yes | Specific reason for returning this item |

#### Drawer Buttons
- **Add Item** — adds another return line
- **Remove** — removes a line item
- **Create RTS** — saves as draft

### Approve RTS Button
- Deducts the return quantities from the relevant stock batches
- Irreversible once approved

### Print Button
- Available on approved RTS records
- Generates a printable RTS document for the supplier

---

## 13. Stock Batches (Inventory)

**URL:** `/inventory-stock`  
**Access:** admin / warehouse (full), sales_rep / agent / accountant (view)

### Purpose
Displays the full inventory of stock batches across all three store types. Uses a FIFO (First In, First Out) model — the oldest batches are consumed first during any deduction (invoice, MIN, RTS).

### Store Types

| Store Type | Description |
|---|---|
| `raw_material` | Ingredients and materials used in production |
| `finished_goods` | Packaged finished products ready for quality check before distribution |
| `marketing` | Finished goods loaded onto vehicles for sales distribution |

### Filter Bar

| Control | Type | Description |
|---|---|---|
| **Product ID** | Number | Filter by specific product numeric ID |
| **Category** | Text | Filter by product category text |
| **Store Type** | Select | `All Stores` / `Raw Material` / `Finished Goods` / `Marketing` |
| **Expiry Within (days)** | Number | Show only batches expiring within this many days |

#### Buttons
- **Apply Filters** — runs the query with current filter values
- **Reset** — clears all filters and reloads the full list

### Stock Batches Table

| Column | Description |
|---|---|
| Product | Product name |
| Category | Product category |
| Batch No | The batch identifier (from GRN, production, or import) |
| Store Type | Which of the three stores this batch is in |
| Qty Available | Current available quantity (after FIFO deductions) |
| Cost Price | Unit cost price for this batch |
| Expiry Date | Expiry date if applicable; blank for non-perishable items |

> **How FIFO works:** When a sales invoice is created, the system automatically deducts stock from the **oldest batch first** (earliest `grn_item_id` or import sequence) in the `marketing` store. The exact deductions are recorded in `invoice_line_fifo_allocations` for full traceability.

---

## 14. Stock Adjustments

**URL:** `/stock-adjustments`  
**Access:** admin / warehouse (full), accountant (view)

### Purpose
Records unplanned changes to stock quantities — losses from spillage, damage in storage, theft, or manual corrections. Each adjustment is logged with a reason for audit purposes.

### Record Adjustment Form

| Field | Type | Required | Description |
|---|---|---|---|
| **Product ID** | Number | Yes | Numeric ID of the product to adjust |
| **Batch ID** | Number | No | If blank, the system finds the oldest applicable batch. If specified, adjusts that specific batch. |
| **Adjustment Type** | Select | Yes | `Loss` (shrinkage, spillage) / `Damage` (physical damage) / `Correction` (data entry correction) |
| **Quantity** | Number (≥ 0.01) | Yes | The quantity to deduct |
| **Reason** | Textarea | Yes | Free-text explanation for audit trail |

#### Button
- **Record Adjustment** — writes the adjustment and deducts from inventory

### Adjustment History Table

| Column | Description |
|---|---|
| Product | Product name |
| Batch | Batch number affected |
| Type | `loss`, `damage`, or `correction` badge |
| Quantity | Quantity deducted |
| Reason | The entered reason text |
| Date & Time | Timestamp of the adjustment |

> All adjustments are logged in the `activity_log` table with the user ID for audit traceability.

---

## 15. Stock Alerts

**URL:** `/stock-alerts`  
**Access:** admin / warehouse (view), others (hidden)

### Purpose
Real-time monitoring dashboard for critical stock conditions — items running low and items approaching expiry.

### Summary Cards (top of page)

| Card | Description |
|---|---|
| **Low Stock** | Total count of products at or below their reorder level |
| **Expiry Alerts** | Total count of batches with a non-null expiry date expiring within 30 days |
| **Critical Expiry** | Count of batches expiring within 7 days |
| **Warning Expiry** | Count of batches expiring between 8 and 30 days |

#### Refresh Button
- Manually reloads both the low stock and expiry data from the server
- Shows a spinner during loading

### Tab 1 — Low Stock

**Table:**

| Column | Description |
|---|---|
| Product | Product name |
| Category | Product category |
| Available Qty | Current total available quantity across all batches |
| Reorder Level | The configured threshold quantity |
| Gap | How far below the reorder level the stock currently is (negative means below threshold) |

Rows are sorted by severity (most critical first).

### Tab 2 — Expiry Alerts

**Table:**

| Column | Description |
|---|---|
| Product | Product name |
| Batch No | Batch reference |
| Qty Available | Current quantity in this batch |
| Expiry Date | Date the batch expires |
| Severity | `critical` (≤7 days, red badge) / `warning` (≤30 days, amber badge) |

---

## 16. Stock Reports

**URL:** `/stock-reports`  
**Access:** admin / warehouse / accountant (full)

### Purpose
Generates two downloadable reports: a current balance snapshot and a batch aging analysis.

### Filter Bar

| Control | Type | Description |
|---|---|---|
| **Category** | Text | Filter to a specific product category |
| **Store Type** | Select | `All Stores` / `Raw Material` / `Finished Goods` / `Marketing` |
| **Batch Created From** | Date | Filter batches created on or after this date |
| **Batch Created To** | Date | Filter batches created on or before this date |

### Tab 1 — Balance Report

Shows current inventory snapshot.

#### Buttons
- **Load Balance** — runs the query and populates the table
- **Balance (.xlsx)** — downloads the balance report as an Excel file

**Table:**

| Column | Description |
|---|---|
| Product | Product name |
| Batch No | Batch reference |
| Qty Available | Current available quantity |
| Store Type | Which store this batch is in |
| Expiry Date | Expiry date if applicable |

### Tab 2 — Aging Report

Shows how old each batch is based on its creation date.

#### Buttons
- **Load Aging** — runs the query and populates the table
- **Aging (.xlsx)** — downloads the aging report as an Excel file

**Table:**

| Column | Description |
|---|---|
| Product | Product name |
| Batch No | Batch reference |
| Age (days) | Number of days since this batch was created |
| Qty Available | Current available quantity |
| Expiry Date | Expiry date if applicable |
| Age Group | `fresh` (≤30 days) / `normal` (≤90 days) / `aging` (≤180 days) / `old` (>180 days) |

---

## 17. Bill of Materials (BOM)

**URL:** `/bom`  
**Access:** admin (full), warehouse (view), others (hidden)

### Purpose
Defines the ingredient recipe for each finished product. Each BOM is versioned — a new version can be created without deleting history. Only one version per product can be `active` at a time; older versions become `old`.

### BOM List Table

| Column | Description |
|---|---|
| Finished Product | The product this BOM is for |
| Version | Sequential version number (e.g., v1, v2) |
| Status | `active` (green) or `old` (grey) |
| Ingredients | Count of raw material lines in this version |
| Est. Unit Cost | Estimated cost per finished unit based on ingredient quantities × cost prices |

### Create New BOM Version Drawer

| Field | Type | Required | Description |
|---|---|---|---|
| **Finished Product** | Select | Yes | Choose the finished good this recipe is for. A new version number is assigned automatically. |

**Ingredient Lines** (one or more required):

| Field | Type | Required | Description |
|---|---|---|---|
| **Raw Material** | Select | Yes | The raw material ingredient |
| **Qty / Unit** | Number | Yes | Quantity of this ingredient per batch of finished product |
| **Unit** | Text | Yes | Unit of measure for this ingredient (e.g., kg, L, g) |

#### Drawer Buttons
- **Add Ingredient** — adds another ingredient row
- **Remove** (× per row) — removes an ingredient
- **Create BOM Version** — saves the new version. The previous active version is automatically set to `old`.

---

## 18. Production Orders

**URL:** `/production-orders`  
**Access:** admin / warehouse (full), others (hidden)

### Purpose
Plans and tracks production runs. Links to the active BOM to calculate material requirements, issues materials (via MIN), records actual output, and updates finished goods inventory when complete.

### Status Flow

```
Draft → Approved → In Progress → Completed
              ↘                 ↘
           Cancelled          Cancelled
```

| Status | Meaning |
|---|---|
| `draft` | Planned but not yet approved to proceed |
| `approved` | Approved to start; material availability confirmed |
| `in_progress` | Production has started; materials issued |
| `completed` | Production finished; FG stock updated |
| `cancelled` | Stopped before completion |

### Production Order List Table

| Column | Description |
|---|---|
| Order # | Auto-generated reference |
| Finished Product | Product being manufactured |
| Planned Qty | Target output quantity |
| Status | Current status badge |
| Planned Date | Scheduled production date |
| Actions | View / Status transitions |

### Create New Production Order Drawer

| Field | Type | Required | Description |
|---|---|---|---|
| **Finished Product** | Select | Yes | The finished good to produce. Must have an active BOM. |
| **Planned Quantity** | Number | Yes | Target output quantity (e.g., 500 kg) |
| **Planned Date** | Date | No | Scheduled date for the production run |

### Production Detail View

#### Material Requirements Table

| Column | Description |
|---|---|
| Material | Raw material name |
| Required | Quantity needed based on BOM × planned quantity |
| Available | Current stock in `raw_material` store |
| Shortage | Required − Available (shown in red if negative) |

#### Status Transition Buttons

| Button | Condition | Action |
|---|---|---|
| **Approve** | Status is `draft` | Moves to `approved`; confirms materials should be reserved |
| **Start** | Status is `approved` | Moves to `in_progress`; triggers Material Issue Note creation |
| **Complete Order** | Status is `in_progress` | Opens output entry. After saving output, moves to `completed` and adds FG stock. |
| **Cancel** | Status is `draft`, `approved`, or `in_progress` | Cancels the order |

#### Production Output Entry (In Progress state)

When completing, you record actual output in pack sizes:

| Field | Description |
|---|---|
| **Pack size** | Size/description of the packaging unit (e.g., "1kg bag", "500g pack") |
| **Quantity** | Number of units produced in this pack size |

- **Add Row** — adds another pack size row
- **Save Output** — saves current quantities without completing
- **Complete Order** — finalises quantities and moves to `completed`, creating `finished_goods` stock batches

---

## 19. Material Issue Notes (MIN)

**URL:** `/material-issue-notes`  
**Access:** admin / warehouse (full), others (hidden)

### Purpose
Formally records the issue of raw materials from the `raw_material` store to the production floor. Created automatically when a Production Order is started. Uses FIFO to determine which batches to deduct.

### MIN List Table

| Column | Description |
|---|---|
| MIN Number | Auto-generated reference |
| Production Order | The linked production order |
| Status | `draft` or `approved` |
| Actions | Approve button (warehouse / admin) |

### Create MIN Form

| Field | Type | Required | Description |
|---|---|---|---|
| **Approved Production Order** | Select | Yes | Choose an approved production order. The system pre-calculates required material quantities from the BOM. |

#### Button
- **Create MIN** — generates the MIN with FIFO-resolved batch deduction lines

### MIN Detail

**Material Lines Table:**

| Column | Description |
|---|---|
| Raw Material | Ingredient name |
| Batch | Specific batch to deduct from (FIFO resolved) |
| Deducted Qty | Quantity to deduct from this batch |

#### Approve MIN Button
- Deducts raw material quantities from inventory batches
- Irreversible — stock is permanently deducted from the `raw_material` store

---

## 20. Stock Transfers (STN)

**URL:** `/stock-transfers`  
**Access:** admin / warehouse (full), others (hidden)

### Purpose
Moves finished goods from the `finished_goods` store to the `marketing` store. This is required before products can be loaded onto vehicles for distribution. Represents quality-checked stock being released for sale.

### Status Flow

```
Draft → Approved (stock moved from FG → Marketing)
```

### STN List Table

| Column | Description |
|---|---|
| STN Number | Auto-generated reference |
| Date | Date created |
| Status | `draft` or `approved` |
| Actions | Approve button |

### Create New STN Drawer

**Header:**

| Field | Type | Required | Description |
|---|---|---|---|
| **Notes** | Textarea | No | Transfer reference or notes |

**Transfer Lines:**

| Field | Type | Required | Description |
|---|---|---|---|
| **FG Batch** | Select | Yes | Choose a batch from the `finished_goods` store. Selecting auto-fills Product ID. |
| **Product ID** | Text | Auto | Filled automatically from the selected batch |
| **Quantity** | Number | Yes | Quantity to transfer to marketing store |

#### Buttons
- **Add Line** — adds another transfer line
- **Remove** — removes a line
- **Create STN** — saves as draft

#### Approve STN Button
- Deducts quantities from `finished_goods` batches
- Creates new equivalent batches in `marketing` store
- These marketing batches are then available for loading sheet allocation

---

## 21. Customers

**URL:** `/customers`  
**Access:** admin / accountant (full), sales_rep / agent (own territory), warehouse (view)

### Purpose
Manages the customer master database including credit limits, category assignment, and overdue status tracking.

### Filter Bar

| Control | Type | Description |
|---|---|---|
| **Search** | Text | Searches name and phone number. Results update on typing. |
| **Category** | Select | Filter to a specific customer category |
| **Overdue** | Select | `Any` / `Overdue only` / `Not overdue` |
| **Active only** | Checkbox | Shows only active customers when checked |

#### Button
- **Apply** — runs the query with current filter values

### Customer List Table

| Column | Description |
|---|---|
| Name | Customer name. If the customer has overdue invoices beyond grace period, an `⚠ Overdue` badge is shown. |
| Category | Customer category name |
| Phone | Contact phone number |
| Credit limit | Maximum credit amount in LKR |
| Status | `Active` / `Inactive` badge |
| Actions | Edit / Deactivate (admin/accountant) |

### New / Edit Customer Drawer

| Field | Type | Required | Description |
|---|---|---|---|
| **Name** | Text | Yes | Full customer name. Must be unique. |
| **Category** | Select | No | Assigns this customer to a category (affects default discount and grace period) |
| **Credit limit** | Number | No | Maximum outstanding balance allowed (LKR). 0 means cash-only. |
| **Phone** | Text | No | Contact number |
| **Address** | Textarea | No | Delivery or billing address |

#### Drawer Buttons
- **Save** — creates or updates the customer record
- **Cancel** (X) — closes without saving

### Deactivate
- Requires confirmation dialog
- Deactivated customers cannot receive new invoices
- Existing invoices and records are preserved

---

## 22. Customer Detail

**URL:** `/customers/:id`  
**Access:** admin / accountant (full), sales_rep / agent (own territory)

### Purpose
Full 360° view of a single customer: credit position, open invoices, post-dated cheques, and activity history.

### Customer Header
- Customer name, category
- Default discount % from their category
- If the customer is overdue, an orange warning bar is shown: *"This customer has overdue invoices exceeding the grace period."*
- **Grant credit override** button (admin only — see below)

### Credit Position Panel

| Metric | Description |
|---|---|
| **Credit limit** | Configured maximum credit |
| **Outstanding** | Sum of all open and partial invoice balances |
| **Pending PDC** | Total value of post-dated cheques not yet cleared |
| **Available** | Credit limit − Outstanding − Pending PDC |

A visual progress bar shows the percentage of credit limit used.

### Add Open Invoice Form (Admin / Accountant)

Used to manually record a pre-existing invoice (e.g., from before the ERP was deployed).

| Field | Type | Required | Description |
|---|---|---|---|
| **Invoice #** | Text | Yes | Reference number |
| **Balance due** | Number | Yes | Outstanding amount |
| **Due date** | Date | Yes | Payment due date |

- **Add invoice** button — saves the record

### Open Invoices Table

| Column | Description |
|---|---|
| Invoice # | Reference number |
| Balance | Outstanding balance |
| Due | Due date |
| Status | `open` or `partial` badge |
| Actions | **Mark paid** button — closes the invoice (sets balance to 0, status to `paid`) |

### Add Post-Dated Cheque Form (Admin / Accountant)

| Field | Type | Required | Description |
|---|---|---|---|
| **Cheque #** | Text | Yes | Bank cheque reference number |
| **Bank** | Text | Yes | Issuing bank name |
| **Amount** | Number | Yes | Cheque value |
| **Cheque date** | Date | Yes | Date the cheque should be presented |

- **Add PDC** button — records the cheque

### Post-Dated Cheques Table

| Column | Description |
|---|---|
| # | Cheque number |
| Bank | Issuing bank |
| Amount | Cheque value |
| Date | Presentation date |
| Status | `pending` / `cleared` / `bounced` |
| Actions | **Clear** button — marks the cheque as cleared (funds received) |

### Credit Override (Admin Only)

When a customer has exceeded their credit limit but a sale must proceed, an admin can grant a temporary override.

- Click **Grant credit override** button
- A modal opens with a confirmation form
- Override is recorded with date and approving user

### Activity Log Table

| Column | Description |
|---|---|
| When | Timestamp |
| Action | Type of activity (e.g., invoice_created, payment_applied) |
| Details | Free-text description of the action |

---

## 23. Customer Categories

**URL:** `/customer-categories`  
**Access:** admin (full), all others (view)

### Purpose
Groups customers into categories that share discount rates and overdue grace periods. Also configures global credit note settlement order.

### System Settings Panel (Admin Only)

| Setting | Type | Description |
|---|---|---|
| **Overdue grace (days)** | Number | Number of days after a due date before a customer is considered "overdue". E.g., setting 7 means invoices are only flagged as overdue 7 days after their due date. |
| **Credit note settlement order** | Select | `Oldest unpaid invoice first` (FIFO) — credit notes are applied starting from the oldest invoice. `Newest unpaid invoice first` (LIFO) — credit notes are applied to the most recent invoice first. |

- **Save** button — persists both settings

### Category List Table

| Column | Description |
|---|---|
| Name | Category name (e.g., "Wholesale", "Retail", "Key Account") |
| Default discount | Percentage discount applied to all line items for customers in this category |
| Active | `Yes` / `No` |
| Actions | Edit button (admin only) |

### New / Edit Category Drawer (Admin Only)

| Field | Type | Required | Description |
|---|---|---|---|
| **Name** | Text | Yes | Category name. Must be unique. |
| **Default discount %** | Number (0–100) | No | Automatically applied to every sales line for customers in this category. 0 means no discount. |

#### Drawer Buttons
- **Save** — creates or updates the category

---

## 24. Salespersons

**URL:** `/salespersons`  
**Access:** admin (full), sales_rep / agent (view own), accountant / warehouse (view)

### Purpose
Links system user accounts to salesperson profiles. A salesperson profile is required before a user can be assigned to sales routes and appear in loading sheets.

### Salespersons Table

| Column | Description |
|---|---|
| ID | Salesperson profile ID |
| User | Full name and username of the linked user account |
| Kind | `sales_rep` or `agent` — determines which loading sheets they can be assigned to |
| Active | Whether the salesperson profile is active |

### Link User Drawer (Admin Only)

| Field | Type | Required | Description |
|---|---|---|---|
| **User ID** | Number | Yes | The numeric ID of the user account to link |
| **Kind** | Select | Yes | `Sales rep` (employed salesperson) or `Agent` (independent commission agent) |

#### Drawer Buttons
- **Create** — links the user to a salesperson profile

---

## 25. Sales Routes

**URL:** `/sales-routes`  
**Access:** admin (full), sales_rep / agent (view own), accountant (view)

### Purpose
Defines geographic or logistical sales territories. Each route is assigned to one salesperson and contains multiple shops (retail outlets).

### Routes Table

| Column | Description |
|---|---|
| Name | Route name (e.g., "Colombo North", "Kandy Town") |
| Region | Geographic region description |
| Rep | Assigned salesperson name |
| Actions | Edit (admin) |

### New / Edit Route Drawer (Admin Only)

| Field | Type | Required | Description |
|---|---|---|---|
| **Name** | Text | Yes | Route name. Must be unique. |
| **Region** | Text | No | Geographic region or area description |
| **Assigned sales rep** | Select | Yes | Choose from active salesperson profiles |

#### Drawer Buttons
- **Save** — creates or updates the route

---

## 26. Shops

**URL:** `/shops`  
**Access:** admin (full), sales_rep / agent (own routes), accountant / warehouse (view)

### Purpose
Registers individual retail outlets or shop customers that are visited on sales routes. Each shop is linked to a customer (for invoicing) and a route (for visit scheduling).

### Filter Bar

| Control | Type | Description |
|---|---|---|
| **Overdue visits only** | Checkbox | When checked, shows only shops whose `next_visit_date` has passed |

### Shops Table

| Column | Description |
|---|---|
| Shop | Shop name |
| Customer | Linked customer name |
| Route | Assigned sales route |
| Next visit | Scheduled next visit date. Shows an `OVERDUE` badge in red if the date has passed. |

### New Shop Drawer (Admin)

| Field | Type | Required | Description |
|---|---|---|---|
| **Shop name** | Text | Yes | Name of the retail outlet |
| **Customer** | Select | Yes | The customer account linked to this shop (invoices are created under this customer) |
| **Route** | Select | Yes | The sales route this shop belongs to |
| **Next visit** | Date | No | Scheduled date for the next sales visit |
| **Address** | Textarea | No | Physical address of the shop |

#### Drawer Buttons
- **Save** — creates the shop record

---

## 27. Loading Sheets

**URL:** `/loading-sheets`  
**Access:** admin / warehouse (full), sales_rep / agent (create own)

### Purpose
Documents the products loaded onto a salesperson's vehicle before a sales run. Products are taken from the `marketing` store. Once approved, the salesperson carries these goods to sell at shops.

### Status Flow

```
Draft → Approved → (Unloading created on return)
     ↘ Cancelled
```

### Filter Bar

| Control | Type | Options |
|---|---|---|
| **Status** | Select | All / Draft / Approved / Cancelled |

### Loading Sheets List Table

| Column | Description |
|---|---|
| Number | Auto-generated reference (e.g., `LS-2026-001`) — clickable to open detail |
| Salesperson | Name of the rep/agent |
| Kind | `sales_rep` or `agent` |
| Status | Current status badge |
| Date | Creation date |
| Actions | View button |

### Create New Loading Sheet — `/loading-sheets/new`

| Field | Type | Required | Description |
|---|---|---|---|
| **Salesperson** | Select | Yes | Choose an agent or sales rep from active profiles |
| **Notes** | Textarea | No | Vehicle details, run notes |

**Product Lines** (products from marketing store):

| Field | Type | Required | Description |
|---|---|---|---|
| **Product** | Select | Yes | Choose from products available in the `marketing` store |
| **Qty** | Number | Yes | Quantity to load onto the vehicle |

#### Buttons
- **+ Line** — adds another product line
- **Remove** (× per row) — removes that line
- **Create draft** — saves the loading sheet as draft

### Loading Sheet Detail Page

#### Summary Section
- Sheet number, salesperson name and kind, status, notes

#### Product Lines Table

| Column | Description |
|---|---|
| Product (SKU) | Product name and SKU |
| Requested | Quantity requested on the sheet |
| Marketing qty | Current available quantity in the marketing store |
| Loaded | Actual quantity confirmed as loaded |
| Shortfall | Difference between requested and available. Shows a `SHORT` badge if insufficient stock. |

#### Action Buttons

| Button | Who | Condition | Action |
|---|---|---|---|
| **Approve** | warehouse / admin | Status is `draft` | Deducts loaded quantities from `marketing` store; moves to `approved` |
| **Cancel draft** | admin | Status is `draft` | Cancels the loading sheet |
| **Create unloading** | warehouse / admin | Status is `approved` | Creates a draft Unloading record for this sheet's return |

---

## 28. Unloadings

**URL:** `/unloadings`  
**Access:** admin / warehouse (full), sales_rep / agent (create own)

### Purpose
Records the products returned to the warehouse at the end of a sales run. The returned quantities are compared to what was originally loaded to detect discrepancies (theft, loss, or counting errors).

### Status Flow

```
Draft → Approved (marketing store restored; discrepancy flag set)
     ↘ Cancelled
```

### Filter Bar

| Control | Type | Options |
|---|---|---|
| **Status** | Select | All / Draft / Approved / Cancelled |

### Unloadings List Table

| Column | Description |
|---|---|
| Number | Auto-generated reference — clickable to open detail |
| Loading sheet | Reference to the originating loading sheet |
| Status | Current status badge |
| Actions | View button |

### Create New Unloading — `/unloadings/new`

| Field | Type | Required | Description |
|---|---|---|---|
| **Approved loading sheet ID** | Number | Yes | The ID of the approved loading sheet for this run |
| **Notes** | Textarea | No | Any end-of-day observations |

- **Create draft** — creates the unloading record and pre-fills the product lines from the loading sheet

### Unloading Detail Page

#### Summary Section
- Unloading number, linked loading sheet number, status
- **Has discrepancy** flag — shows if the quantities returned differ from quantities loaded (set automatically on approval)

#### Quantity Entry Table (Draft mode — editable)

| Column | Description |
|---|---|
| Product | Product name |
| Qty returned | Editable input field. Enter the physical count of each product returned. |

#### Action Buttons

| Button | Who | Condition | Action |
|---|---|---|---|
| **Save quantities** | warehouse / admin | Status is `draft` | Saves entered quantities without approving |
| **Approve** | warehouse / admin | Status is `draft` | Confirms quantities, restores stock to `marketing` store, sets `has_discrepancy` flag |
| **Cancel draft** | admin | Status is `draft` | Cancels the unloading |

> **Discrepancy logic:** If any product's returned quantity differs from what was loaded, `has_discrepancy` is set to `TRUE` on the unloading record. This is used for management review and loss investigation.

---

## 29. Sales References

**URL:** `/sales-references`  
**Access:** admin (full), sales_rep / agent (own), accountant (view)

### Purpose
A sales reference is the pre-invoice document created during or after a shop visit. It records which products were sold, at what price, and on what visit date. The sales reference is then **submitted** to generate a formal invoice.

### Status Flow

```
Draft → Submitted (Invoice generated)
     ↘ (abandoned — stays as draft)
```

### Sales Reference List Table

| Column | Description |
|---|---|
| ID | Reference ID (linked to detail page) |
| Shop | Shop where the sale occurred |
| Visit | Visit date |
| Next visit | Scheduled next visit date |
| Status | `draft` or `submitted` |
| Actions | View button |

### Create New Sales Reference — `/sales-references/new`

| Field | Type | Required | Description |
|---|---|---|---|
| **Salesperson** | Select | Admin only — selects who to create the ref for. Sales reps automatically use their own profile. | Yes |
| **Shop** | Select | Yes | Choose from shops on the salesperson's assigned routes |
| **Visit date** | Date | Yes | Date the shop was visited |
| **Next visit date** | Date | Yes | Scheduled date for the next visit — updates the shop's next_visit_date |
| **Notes** | Textarea | No | Sales notes, customer comments |

**Product Lines** (one or more required):

| Field | Type | Required | Description |
|---|---|---|---|
| **Product** | Select | Yes | Finished product being sold (from marketing store) |
| **Qty** | Number | Yes | Quantity sold |
| **Unit price** | Number | No | Override price per unit. If blank, uses the product's default selling price. |
| **Extra %** | Number (0–100) | No | Additional discount percentage on top of the category discount |

#### Buttons
- **Add line** — adds another product line
- **Save draft** — saves the reference as a draft for later review

### Sales Reference Detail Page — `/sales-references/:id`

Shows the full reference with all lines. In `draft` status, all fields are editable.

#### Submit Section (Draft mode only)

Before generating the invoice, select payment terms:

| Field | Type | Required | Description |
|---|---|---|---|
| **Payment type** | Select | Yes | `Cash` — paid in full immediately. `Credit` — entire amount on account. `Partial` — part paid now, remainder on account. |
| **Amount paid now** | Number | Only if `Partial` | The amount received at point of sale |
| **Due date** | Date | Only if `Credit` or `Partial` | When the outstanding balance is due |

#### Buttons

| Button | Condition | Action |
|---|---|---|
| **Save draft** | Status is `draft` | Saves all changes to the draft |
| **Add line** | Status is `draft` | Adds a new product line |
| **Submit** | Status is `draft` | Validates stock availability, applies FIFO stock deduction, generates invoice, moves status to `submitted` |

> **On Submit:** The system checks the customer's credit limit, deducts stock from the `marketing` store using FIFO, generates a sequential invoice number, and creates a `customer_invoice` record. If the customer is over their credit limit, the submission is blocked unless a credit override exists.

---

## 30. Invoices

**URL:** `/invoices`  
**Access:** admin / accountant (full), sales_rep / agent (own)

### Purpose
Lists all generated invoices. Invoices are created automatically when a Sales Reference is submitted — they cannot be created manually through this screen.

### Filter Bar

| Control | Type | Options |
|---|---|---|
| **Status** | Select | All / Open / Partial / Paid / Cancelled |

### Invoice List Table

| Column | Description |
|---|---|
| Number | Invoice reference number (e.g., `INV-2026-00001`) — clickable |
| Customer | Customer name |
| Shop | Shop name |
| Date | Invoice date |
| Total | Total invoice amount |
| Balance | Outstanding unpaid balance |
| Status | `open`, `partial`, `paid`, or `cancelled` badge |
| Actions | View button |

### New Sales Reference Link
- **New sales reference** button — navigates to `/sales-references/new` since invoices are created through the sales reference flow

---

## 31. Invoice Detail

**URL:** `/invoices/:id`  
**Access:** admin / accountant (full), sales_rep / agent (own)

### Purpose
Full detail view of a single invoice with line items, payment tracking, and actions.

### Invoice Summary Panel

| Field | Description |
|---|---|
| Customer | Customer name linked to the invoice |
| Shop | Shop where the sale occurred |
| Status | Current payment status badge |
| Payment type | Cash / Credit / Partial |
| Subtotal | Sum of all line items before VAT |
| VAT (rate %) | VAT amount and applicable rate |
| Total | Subtotal + VAT |
| Paid | Amount already received |
| Balance | Remaining unpaid amount |
| Due date | Payment due date |
| Edit count | Number of times this invoice has been edited |
| Print count | Number of times the PDF has been downloaded |

### Invoice Lines Table

| Column | Description |
|---|---|
| Product | Product name |
| Qty | Quantity invoiced |
| Unit | Unit of measure |
| Cat % | Category discount percentage applied |
| Extra % | Additional rep-applied discount |
| Line total | Net amount for this line after discounts |
| Unit cost | FIFO cost price (for margin calculation — admin/accountant visible) |

### Invoice Actions

| Button | Who | Condition | Description |
|---|---|---|---|
| **Download PDF** | All | Always | Generates and downloads a formatted invoice PDF. Increments `print_count`. |
| **Email invoice** | admin / accountant | Always | Sends the invoice PDF to the customer's email address |
| **New return** | All | Not cancelled | Links to `/returns/new?invoice=:id` — initiates a customer return |
| **Cancel invoice** | admin | Not cancelled | Cancels the invoice after confirmation. Reverses stock (if applicable). |

### Payment Adjustment Section (Not cancelled)

| Field | Type | Who | Description |
|---|---|---|---|
| **Due date** | Date | admin / accountant | Update the payment due date |
| **Amount paid** | Number | admin only | Record a payment received against this invoice |
| **Save** | Button | admin / accountant | Applies changes |

> When an amount is paid: the system subtracts it from `balance_due`, updates `amount_paid`, and changes status from `open` → `partial` (if partially paid) or `partial` → `paid` (if fully settled).

---

## 32. Customer Returns

**URL:** `/returns`  
**Access:** admin / accountant (approve), sales_rep / agent (create)

### Purpose
Handles the formal process of a customer returning goods. Two types are supported:
- **Credit note** — customer receives a credit against future invoices
- **Exchange** — customer receives replacement products

### Status Flow

```
Pending → Approved (stock restored; credit/exchange note generated)
        ↘ Rejected
```

### Returns List Table

| Column | Description |
|---|---|
| ID | Return reference ID |
| Invoice | Linked invoice number |
| Customer | Customer name |
| Type | `credit_note` or `exchange` badge |
| Status | `pending`, `approved`, or `rejected` badge |
| Created | Date the return was submitted |
| Actions | View button |

### Create New Return — `/returns/new`

#### Step 1 — Load Invoice

| Field | Type | Required | Description |
|---|---|---|---|
| **Invoice ID** | Number | Yes | Enter the invoice number the goods were originally sold on |

- **Load batches** — fetches the eligible FIFO allocations for this invoice (quantities that can be returned)

#### Step 2 — Select Lines and Type (after loading)

| Field | Type | Required | Description |
|---|---|---|---|
| **Return type** | Radio | Yes | `Credit note` — issue a credit against the customer's account. `Exchange` — replace with different products. |
| **Replacement product ID** | Number | If exchange | The product to send as replacement |
| **Replacement qty** | Number | If exchange | Quantity of replacement product |

**Return Lines Table** (one row per returnable product):

| Column | Description |
|---|---|
| Product | Product name |
| Batch | The FIFO batch this was deducted from |
| Remaining | Maximum returnable quantity (original invoiced qty minus already-returned qty) |
| Qty | **Editable input** — enter the quantity to return |
| Reason | **Select** — `Expired` / `Damaged` / `Wrong item` / `Other` |

#### Button
- **Submit return** — creates the return in `pending` status

### Return Detail Page — `/returns/:id`

#### Summary
- Customer, shop, return type, status
- Rejection reason (if rejected)
- Credit note number and amount (if approved as credit)
- Exchange note number (if approved as exchange)

#### Return Lines Table

| Column | Description |
|---|---|
| Product | Product returned |
| Batch | Source batch |
| Qty | Quantity returned |
| Line value | Value of returned line |
| Reason | Return reason |

#### Download Buttons (After Approval)
- **Download credit note PDF** — (if credit_note type) downloads the formal credit note document
- **Download exchange note PDF** — (if exchange type) downloads the exchange note

#### Review Actions (Admin / Accountant — Pending status)

| Button | Description |
|---|---|
| **Approve** | Approves the return. Restores stock to `finished_goods` store (FIFO restored). For credit type: creates credit note and applies to oldest/newest invoice per system setting. For exchange type: deducts replacement product stock via FIFO. |
| **Reject** | Opens a textarea for a rejection reason, then **Reject** button finalises |

---

## 33. Notifications

Notifications are generated automatically by the system and delivered to the notification bell in the top bar. They are role-scoped so each user only sees notifications relevant to their work.

### Notification Types

| Type | Who receives it | Condition | Links to |
|---|---|---|---|
| `low_stock` | admin, warehouse | A product's total quantity ≤ its reorder level | `/inventory-stock` |
| `expiry_batch` | admin, warehouse | A stock batch expires within 30 days | `/inventory-stock` |
| `overdue_invoice` | admin, accountant, sales_rep, agent | A customer invoice is past due date + grace period | `/invoices/:id` |
| `visit_reminder` | sales_rep, agent | A shop's next_visit_date is within 2 days | `/shops` |

### Deduplification
- Each notification type has a unique `dedupe_key` per user (e.g., `low_stock:42`)
- Only one **unread** notification per dedupe_key per user exists at a time
- Once a notification is marked as read, a new one can be generated if the condition still applies on the next sync

### Sync Trigger
- Notifications are synced automatically each time you open the notification panel or check the unread count
- The unread count badge is refreshed every 5 minutes in the background

### Notification Panel Controls
- **Mark read** (per notification) — marks a single notification as read
- **Mark all read** — marks all unread notifications as read

---

## 34. System Settings & Credit Configuration

System settings are managed through the Customer Categories page and are accessible to `admin` only.

| Setting | Location | Description |
|---|---|---|
| **Overdue grace days** | Customer Categories | Number of days after invoice due date before a customer is flagged as overdue. Affects notifications and credit block behaviour. |
| **Credit note settlement order** | Customer Categories | Controls which invoice a credit note is applied to first when a customer has multiple open invoices. `first_bill_first` = oldest invoice first (FIFO); `last_bill_first` = newest invoice first (LIFO). |
| **VAT rate** | System (backend setting) | VAT percentage applied to all invoices. Configured in the database. |
| **Rep free discount** | System (backend setting) | Maximum extra discount percentage a sales rep can apply per line item. |
| **Production yield alert threshold** | System (backend setting) | Percentage below which a production order's yield triggers a warning in the Production Efficiency report. |

---

## 35. Business Workflows — End to End

### Workflow 1: Procure Raw Materials

1. **Suppliers** → Add supplier if new
2. **Purchase Orders** → Create PO with product lines → Submit → Admin approves
3. **GRN** → When goods arrive, create GRN against the approved PO → Enter received quantities, batch numbers, cost prices → Approve GRN
4. **Result:** Stock batches created in `raw_material` store

---

### Workflow 2: Manufacture Finished Goods

1. **BOM** → Ensure an active BOM exists for the product
2. **Production Orders** → Create order with planned quantity and date → Approve → Start
3. **Material Issue Notes** → MIN is auto-created on Start → Approve MIN (deducts raw materials)
4. **Production Orders** → Record actual output quantities (by pack size) → Complete Order
5. **Result:** Finished goods stock created in `finished_goods` store

---

### Workflow 3: Prepare for Distribution

1. **Stock Transfers** → Create STN from `finished_goods` → `marketing` store → Approve
2. **Loading Sheets** → Create loading sheet for salesperson → Approve (deducts marketing store)
3. **Result:** Salesperson has goods to sell; marketing store updated

---

### Workflow 4: Sales Run & Invoicing

1. **Sales References** → Salesperson creates reference at the shop: products sold, quantities, visit dates
2. **Submit** → System checks credit, deducts FIFO stock, generates invoice
3. **Invoices** → Finance team can view, download PDF, email, and record payments
4. **Unloadings** → At end of day, salesperson returns unsold goods → Warehouse records quantities → Approve unloading (restores marketing stock, flags discrepancies)
5. **Result:** Invoices created, stock reconciled, next visit date updated

---

### Workflow 5: Handle Customer Returns

1. **Customer Returns** → New return → Enter invoice ID → Load eligible items
2. Select return type (credit / exchange), enter quantities and reasons → Submit
3. Admin/Accountant reviews → Approve or Reject
4. **Result (credit):** FG stock restored, credit note issued and applied to oldest/newest invoice
5. **Result (exchange):** FG stock restored, replacement stock deducted, exchange note issued

---

### Workflow 6: Manage Customer Credit

1. **Customer Categories** → Set grace days and credit note settlement order
2. **Customers** → Set individual credit limits
3. **Customer Detail** → Monitor outstanding, add PDCs, mark invoices paid
4. **Notifications** → Overdue invoice alerts sent to rep and accountant automatically
5. **Credit override** → Admin can grant temporary override for over-limit customers

---

### Workflow 7: Bulk Data Onboarding (First-time setup)

1. **Import** → Type: `Customers` → Upload Excel → Map columns → Validate → Commit
2. **Import** → Type: `Products` → Upload Excel → Map columns → Validate → Commit
3. **Import** → Type: `Stock balances` → Upload Excel → Map columns → Validate → Commit
4. **Import** → Type: `Historical invoices` → Upload Excel (legacy outstanding invoices) → Validate → Commit
5. **Result:** Full opening balances loaded, customer credit positions established

---

## 36. Glossary

| Term | Definition |
|---|---|
| **FIFO** | First In, First Out — the inventory deduction method. Oldest stock batches are consumed first. |
| **GRN** | Goods Received Note — document recording physical receipt of goods from a supplier |
| **RTS** | Return to Supplier — document for sending goods back to a supplier |
| **BOM** | Bill of Materials — recipe defining which raw materials and quantities make one batch of a finished product |
| **MIN** | Material Issue Note — records formal issue of raw materials from store to production |
| **STN** | Stock Transfer Note — moves finished goods from FG store to Marketing store |
| **PDC** | Post-Dated Cheque — a cheque given by a customer dated in the future |
| **Credit note** | A financial document reducing a customer's outstanding balance (issued when goods are returned) |
| **Exchange note** | A document recording replacement goods issued to a customer in lieu of returned goods |
| **Sales reference** | Pre-invoice document created at the point of sale; submitted to generate an invoice |
| **Loading sheet** | Document listing products loaded onto a salesperson's vehicle before a sales run |
| **Unloading** | Document recording products returned from a sales run back to the warehouse |
| **Reorder level** | Minimum stock quantity threshold; falling at or below triggers a low-stock alert |
| **Overdue grace days** | Days after invoice due date before the system treats an invoice as overdue |
| **MTD** | Month to Date — cumulative figure from the 1st of the current month to today |
| **WTD** | Week to Date — cumulative figure from Monday of the current week to today |
| **AR** | Accounts Receivable — money owed to the company by customers |
| **VAT** | Value Added Tax — tax applied to invoice totals |
| **Yield %** | Actual production output ÷ Planned production output × 100 |
| **Discrepancy** | Difference between goods loaded on a vehicle and goods returned — indicates potential loss or error |
| **Dedupe key** | Unique identifier preventing duplicate notifications (e.g., one low-stock alert per product) |
| **Draft status** | A record saved but not yet acted upon — editable and not yet affecting stock or financials |
| **Active/Inactive** | Status flag on master data (suppliers, customers, products) — inactive records are hidden from selection dropdowns |
| **Credit limit** | Maximum outstanding balance a customer is allowed to have at any time |
| **Sales rep** | An employed salesperson managing a sales territory |
| **Agent** | An independent commission-based salesperson managing a sales territory |
| **Marketing store** | The third inventory location — goods here have been quality-checked and transferred for distribution |
| **Territory-scoped** | Data or reports filtered to show only records related to a salesperson's assigned routes |

---

*Document generated by the Vdrex Lanka ERP development team.*  
*Last updated: 2026-04-18*  
*For technical support or system issues, contact the system administrator.*
