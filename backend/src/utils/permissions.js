/**
 * Canonical module keys — shared by auth controller and users controller.
 * These keys match the frontend nav links and ProtectedRoute permission props.
 */

const FINANCE_PAGE_KEYS = [
  'finance_dashboard',
  'finance_cheques',
  'finance_banking_schedule',
  'finance_banking',
  'finance_banks',
  'finance_reconciliation',
  'finance_return_cheques',
  'finance_return_settlements',
];

const ALL_MODULES = [
  // Overview
  'dashboard', 'reporting', 'dist_expenses', 'import', 'users',
  // Procurement
  'suppliers', 'products', 'product_categories', 'purchase_orders', 'grn', 'rts',
  // Inventory
  'inventory_stock', 'stock_adjustments', 'stock_alerts', 'stock_reports',
  // Production
  'bom', 'production_orders', 'material_issue_notes', 'opening_stock', 'opening_stock.approve',
  'stock_transfers', 'stock_transfers.create', 'stock_transfers.approve',
  // Sales & Distribution
  'customer_categories', 'customers', 'salespersons', 'sales_routes', 'shops',
  'shops.create',
  'loading_sheets', 'loading_sheets.approve', 'unloadings', 'unloadings.approve',
  'sales_references', 'invoices', 'invoices.extra_discount', 'returns',
  // Finance & Accounts
  'cash_handovers', 'cash_advances',
  ...FINANCE_PAGE_KEYS,
  // Platform
  'company_branding',
];

const ACCOUNTANT_FINANCE = ['cash_handovers', 'cash_advances', ...FINANCE_PAGE_KEYS];

const ROLE_DEFAULTS = {
  super_admin: [...ALL_MODULES],

  admin: ALL_MODULES.filter((m) => m !== 'company_branding'),

  warehouse: [
    'dashboard', 'reporting',
    'suppliers', 'products', 'product_categories', 'purchase_orders', 'grn', 'rts',
    'inventory_stock', 'stock_adjustments', 'stock_alerts', 'stock_reports',
    'bom', 'production_orders', 'material_issue_notes',
    'opening_stock', 'opening_stock.approve',
    'stock_transfers', 'stock_transfers.create', 'stock_transfers.approve',
    'customer_categories', 'salespersons', 'loading_sheets', 'loading_sheets.approve',
    'unloadings', 'unloadings.approve',
  ],

  sales_rep: [
    'dashboard', 'reporting', 'dist_expenses',
    'inventory_stock',
    'customer_categories', 'customers', 'salespersons', 'sales_routes', 'shops',
    'loading_sheets', 'unloadings', 'sales_references', 'invoices', 'returns',
    'cash_handovers', 'cash_advances',
  ],

  agent: [
    'dashboard', 'reporting', 'dist_expenses',
    'inventory_stock',
    'customer_categories', 'customers', 'salespersons', 'sales_routes', 'shops',
    'loading_sheets', 'unloadings', 'sales_references', 'invoices', 'returns',
    'cash_handovers', 'cash_advances',
  ],

  accountant: [
    'dashboard', 'reporting', 'dist_expenses',
    'suppliers', 'purchase_orders', 'grn', 'rts',
    'inventory_stock', 'stock_adjustments', 'stock_reports',
    'customer_categories', 'customers', 'salespersons', 'sales_routes', 'shops',
    'loading_sheets', 'unloadings', 'sales_references', 'invoices', 'returns',
    ...ACCOUNTANT_FINANCE,
  ],
};

function expandPermissionAliases(perms) {
  const set = new Set(perms);
  if (set.has('cash_handovers')) {
    for (const key of FINANCE_PAGE_KEYS) set.add(key);
  }
  return [...set].sort();
}

/**
 * Compute effective permissions for a user.
 * Starts from role defaults, applies DB overrides (allow / deny).
 * @param {import('pg').Pool|import('pg').PoolClient} db
 * @param {number} userId
 * @param {string} role
 * @returns {Promise<string[]>} sorted list of allowed module keys
 */
async function getEffectivePermissions(db, userId, role) {
  const defaults = new Set(ROLE_DEFAULTS[role] || []);

  const { rows } = await db.query(
    `SELECT module, allowed FROM user_permissions WHERE user_id = $1`,
    [userId]
  );

  for (const row of rows) {
    if (row.allowed) {
      defaults.add(row.module);
    } else {
      defaults.delete(row.module);
    }
  }

  return expandPermissionAliases([...defaults]);
}

module.exports = {
  ALL_MODULES,
  FINANCE_PAGE_KEYS,
  ROLE_DEFAULTS,
  expandPermissionAliases,
  getEffectivePermissions,
};
