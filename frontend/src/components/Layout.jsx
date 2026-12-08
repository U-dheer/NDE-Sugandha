import { useState, useEffect } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { hasPermission } from "../utils/permissions";
import NotificationBell from "./NotificationBell";
import InstallAppButton from "./InstallAppButton";
import CompanyLogo from "./CompanyLogo";
import { useBranding } from "../context/BrandingContext";
import { DEFAULT_BRANDING } from "../config/branding";

/* ─── Icons ──────────────────────────────────────────────────────────────── */
const Icon = {
  dashboard: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  ),
  products: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" />
      <line x1="3" y1="6" x2="21" y2="6" />
      <path d="M16 10a4 4 0 01-8 0" />
    </svg>
  ),
  productCat: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 4h6v6H4z" />
      <path d="M14 4h6v6h-6z" />
      <path d="M4 14h6v6H4z" />
      <path d="M14 14h6v6h-6z" />
      <line x1="7" y1="10" x2="7" y2="14" />
      <line x1="17" y1="10" x2="17" y2="14" />
    </svg>
  ),
  suppliers: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 19.5A2.5 2.5 0 016.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
      <circle cx="10" cy="8" r="2" />
      <path d="M10 12c-1.5 0-3 .8-3 2h6c0-1.2-1.5-2-3-2z" />
    </svg>
  ),
  po: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M9 13l2 2 4-4" />
      <line x1="8" y1="17" x2="16" y2="17" />
    </svg>
  ),
  grn: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" />
      <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
      <line x1="12" y1="22.08" x2="12" y2="12" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  ),
  rts: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 17l-3 3 3 3" />
      <path d="M21 12v2a4 4 0 01-4 4H1" />
      <path d="M4 7l3-3-3-3" />
      <path d="M21 12v-2a4 4 0 00-4-4H1" />
    </svg>
  ),
  inventory: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="3" width="18" height="4" rx="1" />
      <rect x="3" y="10" width="18" height="4" rx="1" />
      <rect x="3" y="17" width="18" height="4" rx="1" />
      <line x1="7" y1="5" x2="7" y2="7" />
      <line x1="7" y1="12" x2="7" y2="14" />
      <line x1="7" y1="19" x2="7" y2="21" />
    </svg>
  ),
  adjustments: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  ),
  alerts: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 01-3.46 0" />
    </svg>
  ),
  reports: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
    </svg>
  ),
  bom: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="7" r="3" />
      <circle cx="6" cy="17" r="3" />
      <circle cx="18" cy="17" r="3" />
      <line x1="10.5" y1="9.5" x2="7.5" y2="14.5" />
      <line x1="13.5" y1="9.5" x2="16.5" y2="14.5" />
    </svg>
  ),
  production: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="14" rx="2" />
      <line x1="8" y1="22" x2="16" y2="22" />
      <line x1="12" y1="18" x2="12" y2="22" />
    </svg>
  ),
  min: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M8 13l2-2 2 2-2 2z" />
      <line x1="12" y1="17" x2="16" y2="17" />
      <line x1="8" y1="17" x2="9" y2="17" />
    </svg>
  ),
  transfer: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="M8 12h8" />
      <path d="M12 8v8" />
      <path d="M2 8h20" />
    </svg>
  ),
  customers: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
      <circle cx="12" cy="7" r="4" />
      <path d="M18 8l2 2 4-4" />
    </svg>
  ),
  categories: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="6" cy="6" r="3" />
      <circle cx="18" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="18" r="3" />
      <line x1="9" y1="6" x2="15" y2="6" />
      <line x1="6" y1="9" x2="6" y2="15" />
      <line x1="18" y1="9" x2="18" y2="15" />
      <line x1="9" y1="18" x2="15" y2="18" />
    </svg>
  ),
  salespersons: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 21v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2" />
      <circle cx="10" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 00-3-3.87" />
      <path d="M16 3.13a4 4 0 010 7.75" />
      <path d="M10 11l2 2 4-4" />
    </svg>
  ),
  route: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="5" r="2" />
      <path d="M12 19l4-14M8 5l-2 14" />
      <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
    </svg>
  ),
  shop: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <path d="M9 6h6" />
      <path d="M9 10h6" />
      <path d="M9 14h4" />
      <rect x="7" y="16" width="10" height="6" rx="1" />
    </svg>
  ),
  truck: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="1" y="3" width="15" height="13" />
      <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
      <circle cx="5.5" cy="18.5" r="2.5" />
      <circle cx="18.5" cy="18.5" r="2.5" />
    </svg>
  ),
  unload: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="7 13 12 18 17 13" />
      <polyline points="7 6 12 11 17 6" />
    </svg>
  ),
  invoice: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <text
        x="12"
        y="16"
        fontSize="8"
        fontWeight="bold"
        textAnchor="middle"
        fill="currentColor"
        stroke="none"
      >
        $
      </text>
      <line x1="8" y1="19" x2="16" y2="19" />
    </svg>
  ),
  clipboard: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2" />
      <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
    </svg>
  ),
  returns: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12a9 9 0 109-9 9.75 9.75 0 00-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M16 8l-3 3 3 3" />
    </svg>
  ),
  upload: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  ),
  users: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 00-3-3.87" />
      <path d="M16 3.13a4 4 0 010 7.75" />
      <path d="M19 8l-2 2-1-1" />
    </svg>
  ),
  logout: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  ),
  menu: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </svg>
  ),
  close: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  ),
  sun: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="5" />
      <line x1="12" y1="1" x2="12" y2="3" />
      <line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
      <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" />
      <line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
      <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </svg>
  ),
  moon: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
    </svg>
  ),
  bluetooth: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5" />
    </svg>
  ),
  shops: () => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2" y="3" width="20" height="18" rx="2" />
      <path d="M2 9h20" />
      <path d="M6 3v-1" />
      <path d="M18 3v-1" />
      <rect x="6" y="12" width="5" height="4" rx="1" />
      <rect x="13" y="12" width="5" height="4" rx="1" />
    </svg>
  ),
  bluetooth: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5"/>
    </svg>
  ),
  shops: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>
      <polyline points="9 22 9 12 15 12 15 22"/>
    </svg>
  ),
};

const ROLE_LABELS = {
  admin: "Administrator",
  warehouse: "Warehouse",
  sales_rep: "Sales Rep",
  agent: "Sales Agent",
  accountant: "Accountant",
};

const ALL = ["admin", "warehouse", "sales_rep", "agent", "accountant"];
const ADMIN = ["admin"];
const OPS = ["admin", "warehouse"];
const PROC = ["admin", "warehouse", "accountant"];
const SALES = ["admin", "sales_rep", "agent", "accountant"];
const NO_WH = ["admin", "sales_rep", "agent", "accountant"]; // no warehouse

// Rep-only sidebar — completely separate from admin nav
const REP_NAV_GROUPS = [
  {
    label: "Field Sales",
    links: [
      { to: '/rep/dashboard',  label: 'My Dashboard',  icon: 'dashboard'  },
      { to: '/rep/routes',     label: 'My Routes',     icon: 'route'      },
      { to: '/rep/my-stock',   label: 'My Van Stock',  icon: 'inventory'  },
      { to: '/rep/printer',    label: 'Link Device',   icon: 'bluetooth'  },
    ],
  },
  {
    label: "Transactions",
    links: [
      { to: '/rep/shops',       label: 'My Shops',      icon: 'shops'     },
      { to: '/invoices',        label: 'Invoices',      icon: 'invoice'   },
      { to: '/credit-debit-notes', label: 'Credit & Debit Notes', icon: 'returns', permission: 'returns' },
      { to: '/rep/end-of-day',  label: 'End of Day',    icon: 'reports'   },
    ],
  },
];

const navGroups = [
  {
    label: "Overview",
    links: [
      {
        to: "/dashboard",
        label: "Dashboard",
        icon: "dashboard",
        roles: ALL,
        permission: "dashboard",
      },
      {
        to: "/reporting",
        label: "Reporting",
        icon: "reports",
        roles: ALL,
        permission: "reporting",
      },
      {
        to: "/distribution-expenses",
        label: "Dist. Expenses",
        icon: "truck",
        roles: NO_WH,
        permission: "dist_expenses",
      },
      {
        to: "/import",
        label: "Import",
        icon: "upload",
        roles: ADMIN,
        permission: "import",
      },
      {
        to: "/users",
        label: "User Management",
        icon: "users",
        roles: ADMIN,
        permission: "users",
      },
    ],
  },
  {
    label: "Procurement",
    collapsible: true,
    defaultOpen: false,
    links: [
      {
        to: "/suppliers",
        label: "Suppliers",
        icon: "suppliers",
        roles: PROC,
        permission: "suppliers",
      },
      {
        to: "/products",
        label: "Products",
        icon: "products",
        roles: OPS,
        permission: "products",
      },
      {
        to: "/product-categories",
        label: "Product Categories",
        icon: "productCat",
        roles: OPS,
        permission: "product_categories",
      },
      {
        to: "/purchase-orders",
        label: "Purchase Orders",
        icon: "po",
        roles: PROC,
        permission: "purchase_orders",
      },
      { to: "/grn", label: "GRN", icon: "grn", roles: PROC, permission: "grn" },
      {
        to: "/rts",
        label: "Return to Supplier",
        icon: "rts",
        roles: PROC,
        permission: "rts",
      },
    ],
  },
  {
    label: "Inventory",
    collapsible: true,
    defaultOpen: false,
    links: [
      { to: '/inventory-stock',   label: 'Stock Batches', icon: 'inventory',   roles: ALL,  permission: 'inventory_stock' },
      { to: '/opening-stock',     label: 'Opening Stock', icon: 'inventory',   roles: OPS,  permission: 'opening_stock', rolesRequired: ['admin', 'warehouse'] },
      { to: '/stock-adjustments', label: 'Adjustments',   icon: 'adjustments', roles: PROC, permission: 'stock_adjustments' },
      { to: '/stock-alerts',      label: 'Alerts',        icon: 'alerts',      roles: OPS,  permission: 'stock_alerts' },
      { to: '/stock-reports',     label: 'Reports',       icon: 'reports',     roles: PROC, permission: 'stock_reports' },
    ],
  },
  {
    label: "Production",
    collapsible: true,
    defaultOpen: false,
    links: [
      {
        to: "/bom",
        label: "Bill of Materials",
        icon: "bom",
        roles: OPS,
        permission: "bom",
      },
      {
        to: "/production-orders",
        label: "Production Orders",
        icon: "production",
        roles: OPS,
        permission: "production_orders",
      },
      {
        to: "/material-issue-notes",
        label: "Material Issue Notes",
        icon: "min",
        roles: OPS,
        permission: "material_issue_notes",
      },
      {
        to: "/stock-transfers",
        label: "Stock Transfers",
        icon: "transfer",
        roles: OPS,
        permission: "stock_transfers",
      },
    ],
  },
  {
    label: "Sales & Distribution",
    collapsible: true,
    defaultOpen: false,
    links: [
      {
        to: "/customer-categories",
        label: "Customer Categories",
        icon: "categories",
        roles: ALL,
        permission: "customer_categories",
      },
      {
        to: "/customers",
        label: "Customers",
        icon: "customers",
        roles: NO_WH,
        permission: "customers",
      },
      {
        to: "/salespersons",
        label: "Salespersons",
        icon: "salespersons",
        roles: ALL,
        permission: "salespersons",
      },
      {
        to: "/sales-routes",
        label: "Sales Routes",
        icon: "route",
        roles: NO_WH,
        permission: "sales_routes",
      },
      {
        to: "/shops",
        label: "Shops",
        icon: "shop",
        roles: NO_WH,
        permission: "shops",
      },
      {
        to: "/loading-sheets",
        label: "Loading Sheets",
        icon: "truck",
        roles: ALL,
        permission: "loading_sheets",
      },
      {
        to: "/unloadings",
        label: "Unloadings",
        icon: "unload",
        roles: ALL,
        permission: "unloadings",
      },
      {
        to: "/sales-return-unloadings",
        label: "Sales Return (SRU)",
        icon: "returns",
        roles: ["admin", "warehouse"],
        permission: "unloadings",
      },
      {
        to: "/sales-references",
        label: "Billing References",
        icon: "clipboard",
        roles: NO_WH,
        permission: "sales_references",
      },
      {
        to: "/invoices",
        label: "Invoices",
        icon: "invoice",
        roles: NO_WH,
        permission: "invoices",
      },
      {
        to: "/returns",
        label: "Customer Returns",
        icon: "returns",
        roles: NO_WH,
        permission: "returns",
      },
      {
        to: "/credit-debit-notes",
        label: "Credit & Debit Notes",
        icon: "returns",
        roles: ["admin", "accountant", "warehouse", "sales_rep", "agent"],
        permission: "returns",
      },
      {
        to: "/admin/rep-visits",
        label: "Rep Visit Tracking",
        icon: "reports",
        roles: ["admin", "super_admin"],
        permission: "dashboard",
      },
    ],
  },
  {
    label: "Accounts & Finance",
    collapsible: true,
    defaultOpen: false,
    links: [
      {
        to: "/finance/dashboard",
        label: "Finance Dashboard",
        icon: "invoice",
        roles: ["admin", "accountant"],
        permission: "finance_dashboard",
      },
      {
        to: "/finance/handovers",
        label: "Cash Handovers",
        icon: "invoice",
        roles: ["admin", "accountant"],
        permission: "cash_handovers",
      },
      {
        to: "/finance/cash-advances",
        label: "Cash Advances",
        icon: "invoice",
        roles: ["admin", "accountant"],
        permission: "cash_advances",
      },
      {
        to: "/finance/cheques",
        label: "Cheque Register",
        icon: "invoice",
        roles: ["admin", "accountant"],
        permission: "finance_cheques",
      },
      {
        to: "/finance/banking-schedule",
        label: "Banking Schedule",
        icon: "invoice",
        roles: ["admin", "accountant"],
        permission: "finance_banking_schedule",
      },
      {
        to: "/finance/banking",
        label: "Bank Deposits",
        icon: "invoice",
        roles: ["admin", "accountant"],
        permission: "finance_banking",
      },
      {
        to: "/finance/banks",
        label: "Bank Accounts",
        icon: "invoice",
        roles: ["admin", "accountant"],
        permission: "finance_banks",
      },
      {
        to: "/finance/reconciliation",
        label: "Reconciliation",
        icon: "returns",
        roles: ["admin", "accountant"],
        permission: "finance_reconciliation",
      },
      {
        to: "/finance/return-cheques",
        label: "Return Cheques",
        icon: "returns",
        roles: ["admin", "accountant"],
        permission: "finance_return_cheques",
      },
      {
        to: "/finance/return-settlements",
        label: "Return Settlements",
        icon: "returns",
        roles: ["admin", "accountant"],
        permission: "finance_return_settlements",
      },
    ],
  },
  {
    label: "Platform",
    links: [
      {
        to: "/super-admin/branding",
        label: "Company Branding",
        icon: "upload",
        permission: "company_branding",
        rolesRequired: ["super_admin"],
      },
    ],
  },
  {
    label: 'Accounts & Finance',
    links: [
      { to: '/finance/dashboard',         label: 'Finance Dashboard',   icon: 'invoice', roles: ['admin','accountant'], permission: 'finance_dashboard' },
      { to: '/finance/handovers',           label: 'Cash Handovers',      icon: 'invoice', roles: ['admin','accountant'], permission: 'cash_handovers' },
      { to: '/finance/cash-advances',       label: 'Cash Advances',       icon: 'invoice', roles: ['admin','accountant'], permission: 'cash_advances'  },
      { to: '/finance/cheques',             label: 'Cheque Register',     icon: 'invoice', roles: ['admin','accountant'], permission: 'finance_cheques' },
      { to: '/finance/banking-schedule',    label: 'Banking Schedule',    icon: 'invoice', roles: ['admin','accountant'], permission: 'finance_banking_schedule' },
      { to: '/finance/banking',             label: 'Bank Deposits',       icon: 'invoice', roles: ['admin','accountant'], permission: 'finance_banking' },
      { to: '/finance/banks',               label: 'Bank Accounts',       icon: 'invoice', roles: ['admin','accountant'], permission: 'finance_banks' },
      { to: '/finance/reconciliation',      label: 'Reconciliation',      icon: 'returns', roles: ['admin','accountant'], permission: 'finance_reconciliation' },
      { to: '/finance/return-cheques',      label: 'Return Cheques',      icon: 'returns', roles: ['admin','accountant'], permission: 'finance_return_cheques' },
      { to: '/finance/return-settlements',  label: 'Return Settlements',  icon: 'returns', roles: ['admin','accountant'], permission: 'finance_return_settlements' },
    ],
  },
];

function loadCollapsedGroups() {
  try {
    return JSON.parse(localStorage.getItem('sidebarCollapsedGroups') || '{}');
  } catch {
    return {};
  }
}

export default function Layout({ title, children }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { branding } = useBranding();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState(loadCollapsedGroups);
  const location = useLocation();

  // Admin dashboard keeps NDE's own platform branding (not the white-labeled
  // company's) so Niolla's operational chrome stays recognizable to platform admins.
  const useNdeSidebarBranding =
    location.pathname === '/dashboard' && user?.role === 'admin';
  const sidebarBranding = useNdeSidebarBranding ? DEFAULT_BRANDING : branding;

  const toggleGroup = (label) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [label]: !prev[label] };
      localStorage.setItem('sidebarCollapsedGroups', JSON.stringify(next));
      return next;
    });
  };

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.body.style.overflow = sidebarOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [sidebarOpen]);

  const initials = user?.fullName
    ? user.fullName
        .split(" ")
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "U";

  return (
    <div className="app-shell">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="sidebar-overlay"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`sidebar${sidebarOpen ? " open" : ""}`}
        role="navigation"
        aria-label="Main navigation"
      >
        {/* Logo */}
        <div className="sidebar-logo">
          <div className="sidebar-logo-icon">
            <CompanyLogo size={34} branding={sidebarBranding} />
          </div>
          <div className="sidebar-logo-text">
            <h1>{sidebarBranding.displayName}</h1>
            <p>{sidebarBranding.tagline || sidebarBranding.legalName}</p>
          </div>
        </div>

        {/* Nav groups */}
        <nav className="sidebar-nav">
          {((user?.role === 'sales_rep') ? REP_NAV_GROUPS : navGroups).map((group) => {
            const visibleLinks = group.links.filter(link => {
              if (user?.role === 'sales_rep') {
                const perms = user?.permissions;
                if (link.permission && Array.isArray(perms) && !hasPermission(perms, link.permission)) return false;
                return true;
              }
              if (
                link.rolesRequired?.length &&
                user?.role &&
                !link.rolesRequired.includes(user.role)
              )
                return false;
              const perms = user?.permissions;
              if (Array.isArray(perms) && link.permission) {
                return hasPermission(perms, link.permission);
              }
              return !link.roles || link.roles.includes(user?.role);
            });
            if (visibleLinks.length === 0) return null;
            const isCollapsed = !!collapsedGroups[group.label];
            return (
            <div key={group.label} className="nav-section">
              <button
                type="button"
                className={`nav-section-label${isCollapsed ? ' collapsed' : ''}`}
                onClick={() => toggleGroup(group.label)}
                aria-expanded={!isCollapsed}
              >
                {group.label}
                <svg className="nav-section-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="6 9 12 15 18 9"/>
                </svg>
              </button>
              {!isCollapsed && (
                <div className="nav-section-links">
                  {visibleLinks.map((link) => {
                    const IconComp = Icon[link.icon];
                    return (
                      <NavLink
                        key={link.to}
                        to={link.to}
                        className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
                      >
                        <span className="nav-icon">
                          {IconComp && <IconComp />}
                        </span>
                        {link.label}
                      </NavLink>
                    );
                  })}
                </div>
              )}
            </div>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="sidebar-footer">
          <div className="user-card">
            <div className="user-avatar">{initials}</div>
            <div className="user-info">
              <div className="user-info-name">{user?.fullName || "User"}</div>
              <div className="user-info-role">
                {ROLE_LABELS[user?.role] || user?.role}
              </div>
            </div>
            <button
              onClick={logout}
              className="logout-btn"
              title="Sign out"
              aria-label="Sign out"
            >
              <Icon.logout />
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="main-content">
        {/* Topbar */}
        <header className="topbar">
          <button
            className="menu-btn"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Toggle navigation"
            aria-expanded={sidebarOpen}
          >
            {sidebarOpen ? <Icon.close /> : <Icon.menu />}
          </button>

          <div className="topbar-title">{title}</div>

          <div className="topbar-actions">
            <InstallAppButton />

            {/* Theme toggle */}
            <button
              className="theme-btn"
              onClick={toggleTheme}
              title={
                theme === "dark"
                  ? "Switch to light mode"
                  : "Switch to dark mode"
              }
              aria-label={
                theme === "dark"
                  ? "Switch to light mode"
                  : "Switch to dark mode"
              }
            >
              {theme === "dark" ? <Icon.sun /> : <Icon.moon />}
            </button>

            <NotificationBell />
          </div>
        </header>

        {/* Page content */}
        <main className="page-body">{children}</main>
      </div>
    </div>
  );
}
