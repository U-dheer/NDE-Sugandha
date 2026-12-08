import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { BrandingProvider } from './context/BrandingContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OfflineProvider }   from './context/OfflineContext';
import { ConfirmProvider } from './components/ConfirmDialog';
import { ToastProvider }   from './components/Toast';
import { ThemeProvider }   from './context/ThemeContext';
import ProtectedRoute      from './components/ProtectedRoute';
import OfflineBanner       from './components/OfflineBanner';

import Login                from './pages/Login';
import Unauthorized         from './pages/Unauthorized';
import LockScreen           from './pages/LockScreen';
import Home                 from './pages/Home';
import CompanyBranding        from './pages/CompanyBranding';
import Users                from './pages/Users';

// Procurement
import Suppliers            from './pages/Suppliers';
import Products             from './pages/Products';
import ProductCategories    from './pages/ProductCategories';
import PurchaseOrders       from './pages/PurchaseOrders';
import Grn                  from './pages/Grn';
import Rts                  from './pages/Rts';

// Inventory
import InventoryStock       from './pages/InventoryStock';
import OpeningStockList         from './pages/OpeningStockList';
import OpeningStockDocumentPage from './pages/OpeningStockDocumentPage';
import OpeningStockPrint        from './pages/OpeningStockPrint';
import StockAdjustments     from './pages/StockAdjustments';
import StockAlerts          from './pages/StockAlerts';
import StockReports         from './pages/StockReports';

// Production
import Bom                  from './pages/Bom';
import ProductionOrders     from './pages/ProductionOrders';
import MaterialIssueNotes   from './pages/MaterialIssueNotes';
import StockTransfers       from './pages/StockTransfers';

// Sales & Distribution
import CustomerCategories   from './pages/CustomerCategories';
import Customers            from './pages/Customers';
import CustomerDetail       from './pages/CustomerDetail';
import Salespersons         from './pages/Salespersons';
import SalespersonProfile   from './pages/SalespersonProfile';
import SalesRoutes          from './pages/SalesRoutes';
import Shops                from './pages/Shops';
import ShopDetail           from './pages/ShopDetail';
import LoadingSheets        from './pages/LoadingSheets';
import LoadingSheetNew      from './pages/LoadingSheetNew';
import LoadingSheetDetail   from './pages/LoadingSheetDetail';
import LoadingSheetEdit     from './pages/LoadingSheetEdit';
import Unloadings           from './pages/Unloadings';
import SalesReturnUnloadings from './pages/SalesReturnUnloadings';
import SalesReturnUnloadingDetail from './pages/SalesReturnUnloadingDetail';
import RepReturnsHub        from './pages/RepReturnsHub';
import RepPreSalesHub       from './pages/RepPreSalesHub';
import UnloadingNew         from './pages/UnloadingNew';
import UnloadingDetail      from './pages/UnloadingDetail';
import SalesReferences      from './pages/SalesReferences';
import SalesReferenceNew    from './pages/SalesReferenceNew';
import SalesReferenceDetail from './pages/SalesReferenceDetail';
import OrderManagement      from './pages/OrderManagement';
import Invoices             from './pages/Invoices';
import InvoiceDetail        from './pages/InvoiceDetail';
import Returns              from './pages/Returns';
import ReturnNew            from './pages/ReturnNew';
import ReturnDetail         from './pages/ReturnDetail';
import CreditDebitNotes     from './pages/CreditDebitNotes';
import AdminRepReturns      from './pages/AdminRepReturns';
import AdminMissedCalls     from './pages/AdminMissedCalls';
import AdminReceiptBackdate from './pages/AdminReceiptBackdate';
import RepMissedCalls       from './pages/RepMissedCalls';
import ReturnStore          from './pages/ReturnStore';
import RepStockOrdersAdmin  from './pages/RepStockOrdersAdmin';

// Rep field flow
import RepRoutes            from './pages/RepRoutes';
import RepRouteShops        from './pages/RepRouteShops';
import RepShopActions       from './pages/RepShopActions';
import RepInvoices          from './pages/RepInvoices';
import RepInvoiceReprint    from './pages/RepInvoiceReprint';
import RepCreateShop        from './pages/RepCreateShop';
import RepInvoiceProducts   from './pages/RepInvoiceProducts';
import RepInvoicePayment    from './pages/RepInvoicePayment';
import RepInvoiceConfirm    from './pages/RepInvoiceConfirm';
import RepReceiptReprint    from './pages/RepReceiptReprint';
import RepCashCollect       from './pages/RepCashCollect';
import RepReturnProducts    from './pages/RepReturnProducts';
import RepPreOrder          from './pages/RepPreOrder';
import RepShopPreOrders     from './pages/RepShopPreOrders';
import RepPreOrderDetail    from './pages/RepPreOrderDetail';
import RepPreOrderConfirm   from './pages/RepPreOrderConfirm';
import RepDashboard         from './pages/RepDashboard';
import RepSyncStatus        from './pages/RepSyncStatus';
import RepReturnsHistory    from './pages/RepReturnsHistory';
import RepMyStock           from './pages/RepMyStock';
import RepPriceList         from './pages/RepPriceList';
import RepEndOfDay          from './pages/RepEndOfDay';
import RepMonthlySummary    from './pages/RepMonthlySummary';
import RepVisitsLog          from './pages/RepVisitsLog';
import RepReports           from './pages/RepReports';
import RepPrinterSetup      from './pages/RepPrinterSetup';
import RepHandover          from './pages/RepHandover';
import AdminRepReport from './pages/AdminRepReport';
import AdminRepVisits from './pages/AdminRepVisits';
import FinanceHandovers          from './pages/FinanceHandovers';
import FinanceCashAdvances       from './pages/FinanceCashAdvances';
import FinanceDashboard          from './pages/FinanceDashboard';
import FinanceCheques            from './pages/FinanceCheques';
import FinanceBankingSchedule    from './pages/FinanceBankingSchedule';
import FinanceBanking            from './pages/FinanceBanking';
import FinanceBanks              from './pages/FinanceBanks';
import FinanceReconciliation     from './pages/FinanceReconciliation';
import FinanceReturnCheques      from './pages/FinanceReturnCheques';
import FinanceReturnSettlements  from './pages/FinanceReturnSettlements';

// Other
import Reporting            from './pages/Reporting';
import DistributionExpenses from './pages/DistributionExpenses';
import Import               from './pages/Import';

// Role arrays are the safety-net fallback when permissions haven't loaded yet
const ALL   = ['admin', 'super_admin', 'warehouse', 'sales_rep', 'agent', 'accountant'];
const ADMIN = ['admin', 'super_admin'];
const OPS   = ['admin', 'super_admin', 'warehouse'];
const PROC  = ['admin', 'super_admin', 'warehouse', 'accountant'];
const NO_WH = ['admin', 'super_admin', 'sales_rep', 'agent', 'accountant'];

// P(permission, fallbackRoles, element) — uses permission key + role fallback
const P = (perm, roles, element, opts) => (
  <ProtectedRoute permission={perm} roles={roles} restrictRoles={opts?.restrictRoles}>{element}</ProtectedRoute>
);

// Redirect sales reps to field dashboard; agents and office roles use /dashboard
function RepAwareRedirect() {
  const { user } = useAuth();
  if (user?.role === 'sales_rep') return <Navigate to="/rep/dashboard" replace />;
  return <Navigate to="/dashboard" replace />;
}

export default function App() {
  return (
    <BrandingProvider>
    <ThemeProvider>
      <OfflineProvider>
      <AuthProvider>
        <ToastProvider>
        <ConfirmProvider>
          <BrowserRouter>
            <OfflineBanner />
            <Routes>
              {/* ── Public ── */}
              <Route path="/login"        element={<Login />} />
              <Route path="/unauthorized" element={<Unauthorized />} />
              <Route path="/locked"       element={<LockScreen />} />

              {/* ── Overview ── */}
              <Route path="/dashboard"             element={P('dashboard',            ALL,   <Home />)} />
              <Route path="/admin/rep-report"      element={P('dashboard',            ['admin','super_admin','accountant'], <AdminRepReport />)} />
              <Route path="/admin/missed-calls"        element={P('dashboard', ['admin','super_admin','accountant'], <AdminMissedCalls />)} />
              <Route path="/admin/receipt-backdates"   element={P('dashboard', ['admin','super_admin','accountant'], <AdminReceiptBackdate />)} />
              <Route path="/admin/rep-monthly-summary" element={P('reporting',       ['admin','super_admin','accountant'], <RepMonthlySummary adminMode />)} />
              <Route path="/finance/dashboard"         element={P('finance_dashboard', ['admin','super_admin','accountant'], <FinanceDashboard />)} />
              <Route path="/finance/handovers"           element={P('cash_handovers', ['admin','super_admin','accountant'], <FinanceHandovers />)} />
              <Route path="/finance/cash-advances"       element={P('cash_advances',  ['admin','super_admin','accountant'], <FinanceCashAdvances />)} />
              <Route path="/finance/cheques"             element={P('finance_cheques', ['admin','super_admin','accountant'], <FinanceCheques />)} />
              <Route path="/finance/banking-schedule"    element={P('finance_banking_schedule', ['admin','super_admin','accountant'], <FinanceBankingSchedule />)} />
              <Route path="/finance/banking"             element={P('finance_banking', ['admin','super_admin','accountant'], <FinanceBanking />)} />
              <Route path="/finance/banks"               element={P('finance_banks', ['admin','super_admin','accountant'], <FinanceBanks />)} />
              <Route path="/finance/reconciliation"      element={P('finance_reconciliation', ['admin','super_admin','accountant'], <FinanceReconciliation />)} />
              <Route path="/finance/return-cheques"      element={P('finance_return_cheques', ['admin','super_admin','accountant'], <FinanceReturnCheques />)} />
              <Route path="/finance/return-settlements"  element={P('finance_return_settlements', ['admin','super_admin','accountant'], <FinanceReturnSettlements />)} />
              <Route path="/reporting"             element={P('reporting',            ALL,   <Reporting />)} />
              <Route path="/distribution-expenses" element={P('dist_expenses',        NO_WH, <DistributionExpenses />)} />
              <Route path="/import"                element={P('import',               ADMIN, <Import />)} />
              <Route path="/users"                 element={P('users',                ADMIN, <Users />)} />
              <Route path="/super-admin/branding"      element={P('company_branding', ['super_admin'], <CompanyBranding />, { restrictRoles: ['super_admin'] })} />
              <Route path="/admin/rep-report"          element={P('reporting',  ADMIN,                     <AdminRepReport />)} />
              <Route path="/admin/rep-visits"         element={P('dashboard',  ['admin','super_admin'], <AdminRepVisits />)} />
              <Route path="/admin/rep-monthly-summary" element={P('reporting', ['admin','super_admin','accountant'], <RepMonthlySummary adminMode />)} />

              {/* ── Procurement ── */}
              <Route path="/suppliers"          element={P('suppliers',          PROC, <Suppliers />)} />
              <Route path="/products"           element={P('products',           OPS,  <Products />)} />
              <Route path="/product-categories" element={P('product_categories', OPS,  <ProductCategories />)} />
              <Route path="/purchase-orders"    element={P('purchase_orders',    PROC, <PurchaseOrders />)} />
              <Route path="/grn"                element={P('grn',                PROC, <Grn />)} />
              <Route path="/rts"                element={P('rts',                PROC, <Rts />)} />

              {/* ── Inventory ── */}
              <Route path="/opening-stock/new" element={P('opening_stock', OPS, <OpeningStockDocumentPage />, { restrictRoles: ['admin', 'warehouse'] })} />
              <Route path="/opening-stock/:id/print" element={P('opening_stock', OPS, <OpeningStockPrint />, { restrictRoles: ['admin', 'warehouse'] })} />
              <Route path="/opening-stock/:id" element={P('opening_stock', OPS, <OpeningStockDocumentPage />, { restrictRoles: ['admin', 'warehouse'] })} />
              <Route path="/opening-stock" element={P('opening_stock', OPS, <OpeningStockList />, { restrictRoles: ['admin', 'warehouse'] })} />
              <Route path="/inventory-stock"   element={P('inventory_stock',   ALL,  <InventoryStock />)} />
              <Route path="/stock-adjustments" element={P('stock_adjustments', PROC, <StockAdjustments />)} />
              <Route path="/stock-alerts"      element={P('stock_alerts',      OPS,  <StockAlerts />)} />
              <Route path="/stock-reports"     element={P('stock_reports',     PROC, <StockReports />)} />

              {/* ── Production ── */}
              <Route path="/bom"                  element={P('bom',                  OPS, <Bom />)} />
              <Route path="/production-orders"    element={P('production_orders',    OPS, <ProductionOrders />)} />
              <Route path="/material-issue-notes" element={P('material_issue_notes', OPS, <MaterialIssueNotes />)} />
              <Route path="/stock-transfers"      element={P('stock_transfers',      OPS, <StockTransfers />)} />

              {/* ── Sales & Distribution ── */}
              <Route path="/customer-categories"   element={P('customer_categories', ALL,   <CustomerCategories />)} />
              <Route path="/customers/:id"          element={P('customers',           NO_WH, <CustomerDetail />)} />
              <Route path="/customers"              element={P('customers',           NO_WH, <Customers />)} />
              <Route path="/salespersons/:id"          element={P('salespersons',        ALL,   <SalespersonProfile />)} />
              <Route path="/salespersons"           element={P('salespersons',        ALL,   <Salespersons />)} />
              <Route path="/sales-routes"           element={P('sales_routes',        NO_WH, <SalesRoutes />)} />
              <Route path="/shops"                  element={P('shops',               NO_WH, <Shops />)} />
              <Route path="/shops/:id"              element={P('shops',               NO_WH, <ShopDetail />)} />
              <Route path="/loading-sheets/new"        element={P('loading_sheets',      ALL,   <LoadingSheetNew />)} />
              <Route path="/loading-sheets/new-pre"    element={P('loading_sheets',      ALL,   <LoadingSheetNew mode="pre" />)} />
              <Route path="/loading-sheets/:id/edit" element={P('loading_sheets',      ALL,   <LoadingSheetEdit />)} />
              <Route path="/loading-sheets/:id"      element={P('loading_sheets',      ALL,   <LoadingSheetDetail />)} />
              <Route path="/loading-sheets"         element={P('loading_sheets',      ALL,   <LoadingSheets />)} />
              <Route path="/unloadings/new"         element={P('unloadings',          ALL,   <UnloadingNew />)} />
              <Route path="/unloadings/:id"         element={P('unloadings',          ALL,   <UnloadingDetail />)} />
              <Route path="/unloadings"             element={P('unloadings',          ALL,   <Unloadings />)} />
              <Route path="/sales-return-unloadings/:id" element={P('unloadings', ['admin','super_admin','warehouse'], <SalesReturnUnloadingDetail />)} />
              <Route path="/sales-return-unloadings"     element={P('unloadings', ['admin','super_admin','warehouse'], <SalesReturnUnloadings />)} />
              <Route path="/order-management"       element={P('sales_references',    NO_WH, <OrderManagement />)} />
              <Route path="/rep-stock-orders"       element={P('dashboard',           ['admin','super_admin','accountant','warehouse'], <RepStockOrdersAdmin />)} />
              <Route path="/sales-references/new"   element={P('sales_references',    NO_WH, <SalesReferenceNew />)} />
              <Route path="/sales-references/:id"   element={P('sales_references',    NO_WH, <SalesReferenceDetail />)} />
              <Route path="/sales-references"       element={P('sales_references',    NO_WH, <SalesReferences />)} />
              <Route path="/invoices/:id"           element={P('invoices',            NO_WH, <InvoiceDetail />)} />
              <Route path="/invoices"               element={P('invoices',            NO_WH, <Invoices />)} />
              <Route path="/returns/new"            element={P('returns',             NO_WH, <ReturnNew />)} />
              <Route path="/returns/:id"            element={P('returns',             NO_WH, <ReturnDetail />)} />
              <Route path="/returns"                element={P('returns',             NO_WH, <Returns />)} />
              <Route path="/rep-returns"            element={P('returns',             ['admin','super_admin','accountant','warehouse'], <AdminRepReturns />)} />
              <Route path="/return-store"           element={P('returns',             ['admin','super_admin','accountant','warehouse'], <ReturnStore />)} />
              <Route path="/credit-debit-notes"     element={P('returns',             NO_WH, <CreditDebitNotes />)} />

              {/* ── Accounts & Finance ── */}
              <Route path="/finance/dashboard"         element={P('finance_dashboard', ['admin','super_admin','accountant'], <FinanceDashboard />)} />
              <Route path="/finance/handovers"           element={P('cash_handovers', ['admin','super_admin','accountant'], <FinanceHandovers />)} />
              <Route path="/finance/cash-advances"       element={P('cash_advances',  ['admin','super_admin','accountant'], <FinanceCashAdvances />)} />
              <Route path="/finance/cheques"             element={P('finance_cheques', ['admin','super_admin','accountant'], <FinanceCheques />)} />
              <Route path="/finance/banking-schedule"    element={P('finance_banking_schedule', ['admin','super_admin','accountant'], <FinanceBankingSchedule />)} />
              <Route path="/finance/banking"             element={P('finance_banking', ['admin','super_admin','accountant'], <FinanceBanking />)} />
              <Route path="/finance/banks"               element={P('finance_banks', ['admin','super_admin','accountant'], <FinanceBanks />)} />
              <Route path="/finance/reconciliation"      element={P('finance_reconciliation', ['admin','super_admin','accountant'], <FinanceReconciliation />)} />
              <Route path="/finance/return-cheques"      element={P('finance_return_cheques', ['admin','super_admin','accountant'], <FinanceReturnCheques />)} />
              <Route path="/finance/return-settlements"  element={P('finance_return_settlements', ['admin','super_admin','accountant'], <FinanceReturnSettlements />)} />

              {/* ── Rep Dashboard & Utilities (NEW) ── */}
              <Route path="/rep/shops/:id"   element={P('invoices',         ['sales_rep','agent'], <ShopDetail />)} />
              <Route path="/rep/shops"       element={P('invoices',         ['sales_rep','agent'], <Shops />)} />
              <Route path="/rep/dashboard"   element={P('dashboard',        ['sales_rep'], <RepDashboard />)} />
              <Route path="/rep/sync"        element={P('dashboard',        ['sales_rep','agent'], <RepSyncStatus />)} />
              <Route path="/rep/returns"     element={P('returns',          ['sales_rep','agent'], <RepReturnsHistory />)} />
              <Route path="/rep/my-stock"    element={P('inventory_stock',  ['sales_rep','agent'], <RepMyStock />)} />
              <Route path="/rep/price-list"  element={P('invoices',         ['sales_rep','agent'], <RepPriceList />)} />
              <Route path="/rep/end-of-day"  element={P('invoices',         ['sales_rep','agent'], <RepEndOfDay />)} />
              <Route path="/rep/monthly-summary" element={P('invoices',         ['sales_rep','agent'], <RepMonthlySummary />)} />
              <Route path="/rep/visits"           element={P('dashboard',        ['sales_rep','agent'], <RepVisitsLog />)} />
              <Route path="/rep/reports"     element={P('invoices',         ['sales_rep','agent'], <RepReports />)} />
              <Route path="/rep/printer"     element={P('invoices',         ['sales_rep','agent'], <RepPrinterSetup />)} />
              <Route path="/rep/handover"   element={P('cash_handovers',   ['sales_rep','agent'], <RepHandover />)} />
              <Route path="/rep/shops/:id"   element={P('invoices',         ['sales_rep','agent'], <ShopDetail />)} />
              <Route path="/rep/shops"       element={P('invoices',         ['sales_rep','agent'], <Shops />)} />

              {/* ── Rep Field Flow (unchanged) ── */}
              <Route path="/rep/invoices/:id/reprint"                                element={P('invoices',     ['sales_rep','agent'], <RepInvoiceReprint />)} />
              <Route path="/rep/invoices"                                            element={P('invoices',     ['sales_rep','agent'], <RepInvoices />)} />
              <Route path="/rep/invoices/:id/reprint"                                element={P('invoices',     ['sales_rep','agent'], <RepInvoiceReprint />)} />
              <Route path="/rep/receipts/:receiptId/reprint"                        element={P('invoices',     ['sales_rep','agent'], <RepReceiptReprint />)} />
              <Route path="/rep/routes"                                              element={P('sales_routes', ['sales_rep','agent'], <RepRoutes />)} />
              <Route path="/rep/routes/:routeId"                                    element={P('shops',        ['sales_rep','agent'], <RepRouteShops />)} />
              <Route path="/rep/routes/:routeId/shops/new"                          element={P('shops',        ['sales_rep','agent'], <RepCreateShop />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId"                      element={P('shops',        ['sales_rep','agent'], <RepShopActions />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/invoice"              element={P('invoices',     ['sales_rep','agent'], <RepInvoiceProducts />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/invoice/payment"      element={P('invoices',     ['sales_rep','agent'], <RepInvoicePayment />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/invoice/confirm"      element={P('invoices',     ['sales_rep','agent'], <RepInvoiceConfirm />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/collect"              element={P('invoices',     ['sales_rep','agent'], <RepCashCollect />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/returns-hub"           element={P('returns',      ['sales_rep','agent'], <RepReturnsHub />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/presales-hub"         element={P('sales_references', ['sales_rep','agent'], <RepPreSalesHub />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/return"               element={P('returns',      ['sales_rep','agent'], <RepReturnProducts />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/preorders"            element={P('sales_references', ['sales_rep','agent'], <RepShopPreOrders />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/preorder"             element={P('sales_references', ['sales_rep','agent'], <RepPreOrder />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/preorder/:refId/confirm" element={P('sales_references', ['sales_rep','agent'], <RepPreOrderConfirm />)} />
              <Route path="/rep/routes/:routeId/shops/:shopId/preorder/:refId"      element={P('sales_references', ['sales_rep','agent'], <RepPreOrderDetail />)} />

              {/* ── Fallback — reps go to rep dashboard, others to admin dashboard ── */}
              <Route path="/"  element={<RepAwareRedirect />} />
              <Route path="*"  element={<RepAwareRedirect />} />
            </Routes>
          </BrowserRouter>
        </ConfirmProvider>
        </ToastProvider>
      </AuthProvider>
      </OfflineProvider>
    </ThemeProvider>
    </BrandingProvider>
  );
}
