export const FINANCE_PAGE_KEYS = [
  'finance_dashboard',
  'finance_cheques',
  'finance_banking_schedule',
  'finance_banking',
  'finance_banks',
  'finance_reconciliation',
  'finance_return_cheques',
  'finance_return_settlements',
];

export const ALL_MODULES = [
  'dashboard', 'reporting', 'dist_expenses', 'import', 'users',
  'suppliers', 'products', 'product_categories', 'purchase_orders', 'grn', 'rts',
  'inventory_stock', 'stock_adjustments', 'stock_alerts', 'stock_reports',
  'bom', 'production_orders', 'material_issue_notes', 'opening_stock', 'opening_stock.approve',
  'stock_transfers', 'stock_transfers.create', 'stock_transfers.approve',
  'customer_categories', 'customers', 'salespersons', 'sales_routes', 'shops', 'shops.create',
  'loading_sheets', 'loading_sheets.approve', 'unloadings', 'unloadings.approve',
  'sales_references', 'invoices', 'invoices.extra_discount', 'returns',
  'cash_handovers', 'cash_advances',
  ...FINANCE_PAGE_KEYS,
  'company_branding',
];

const ACCOUNTANT_FINANCE = ['cash_handovers', 'cash_advances', ...FINANCE_PAGE_KEYS];

export const ROLE_DEFAULTS = {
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
    'customer_categories', 'customers', 'sales_routes', 'shops',
    'loading_sheets', 'unloadings', 'sales_references', 'invoices', 'returns',
    'cash_handovers', 'cash_advances',
  ],
  agent: [
    'dashboard', 'reporting', 'dist_expenses',
    'inventory_stock',
    'customer_categories', 'customers', 'sales_routes', 'shops',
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

/** True when permissions array grants a module (includes cash_handovers → finance pages). */
export function hasPermission(perms, key) {
  if (!Array.isArray(perms)) return false;
  if (perms.includes(key)) return true;
  if (FINANCE_PAGE_KEYS.includes(key) && perms.includes('cash_handovers')) return true;
  return false;
}

// Human-readable labels for each module key
export const MODULE_LABELS = {
  dashboard:              'Dashboard',
  reporting:              'Reporting',
  dist_expenses:          'Distribution Expenses',
  import:                 'Data Import',
  users:                  'User Management',
  company_branding:       'Company Branding',
  suppliers:              'Suppliers',
  products:               'Products',
  product_categories:     'Product Categories',
  purchase_orders:        'Purchase Orders',
  grn:                    'Goods Received Notes (GRN)',
  rts:                    'Return to Supplier (RTS)',
  inventory_stock:        'Inventory / Stock Batches',
  stock_adjustments:      'Stock Adjustments',
  stock_alerts:           'Stock Alerts',
  stock_reports:          'Stock Reports',
  bom:                    'Bill of Materials (BOM)',
  production_orders:      'Production Orders',
  material_issue_notes:   'Material Issue Notes',
  opening_stock:          'Opening Stock',
  stock_transfers:        'Stock Transfers (STN)',
  customer_categories:    'Customer Categories',
  customers:              'Customers',
  salespersons:           'Salespersons',
  sales_routes:           'Sales Routes',
  shops:                  'Shops',
  loading_sheets:         'Loading Sheets',
  unloadings:             'Unloadings',
  sales_references:       'Sales References',
  invoices:               'Invoices',
  returns:                'Customer Returns',
  cash_handovers:         'Cash Handovers',
  cash_advances:          'Cash Advances',
  finance_dashboard:      'Finance Dashboard',
  finance_cheques:        'Cheque Register',
  finance_banking_schedule: 'Banking Schedule',
  finance_banking:        'Bank Deposits',
  finance_banks:          'Bank Accounts',
  finance_reconciliation: 'Reconciliation',
  finance_return_cheques: 'Return Cheques',
  finance_return_settlements: 'Return Settlements',
};

// Sub-module permissions — displayed as nested controls under their parent module
export const SUB_MODULES = {
  opening_stock: [
    { key: 'opening_stock.approve', label: 'Approve open stock' },
  ],
  shops: [
    { key: 'shops.create', label: 'Create New Shops (no edit / delete)' },
  ],
  invoices: [
    { key: 'invoices.extra_discount', label: 'Apply Extra Discount' },
  ],
  loading_sheets: [
    { key: 'loading_sheets.approve', label: 'Approve Loading Sheets' },
  ],
  unloadings: [
    { key: 'unloadings.approve', label: 'Approve Unloading Sheet' },
  ],
  stock_transfers: [
    { key: 'stock_transfers.create', label: 'Create STN (Production Supervisor / Clerk)' },
    { key: 'stock_transfers.approve', label: 'Approve STN' },
  ],
};

export const SUB_MODULE_LABELS = {
  'opening_stock.approve':        'Approve open stock',
  'shops.create':                 'Create New Shops (no edit / delete)',
  'invoices.extra_discount':      'Apply Extra Discount',
  'loading_sheets.approve':       'Approve Loading Sheets',
  'unloadings.approve':           'Approve Unloading Sheet',
  'stock_transfers.create':       'Create STN (Production Supervisor / Clerk)',
  'stock_transfers.approve':      'Approve STN',
};

// Grouped for display in the permissions editor
export const MODULE_GROUPS = [
  {
    label: 'Overview',
    modules: ['dashboard', 'reporting', 'dist_expenses', 'import', 'users'],
  },
  {
    label: 'Procurement',
    modules: ['suppliers', 'products', 'product_categories', 'purchase_orders', 'grn', 'rts'],
  },
  {
    label: 'Inventory',
    modules: ['inventory_stock', 'stock_adjustments', 'stock_alerts', 'stock_reports'],
  },
  {
    label: 'Production',
    modules: ['bom', 'production_orders', 'material_issue_notes', 'opening_stock', 'stock_transfers'],
  },
  {
    label: 'Sales & Distribution',
    modules: ['customer_categories', 'customers', 'salespersons', 'sales_routes', 'shops', 'loading_sheets', 'unloadings', 'sales_references', 'invoices', 'returns'],
  },
  {
    label: 'Finance & Accounts',
    modules: [
      'finance_dashboard',
      'cash_handovers',
      'cash_advances',
      'finance_cheques',
      'finance_banking_schedule',
      'finance_banking',
      'finance_banks',
      'finance_reconciliation',
      'finance_return_cheques',
      'finance_return_settlements',
    ],
  },
];
