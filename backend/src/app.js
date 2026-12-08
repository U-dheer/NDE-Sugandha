const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const path = require('path');
const errorHandler = require('./middleware/errorHandler');
const notFound = require('./middleware/notFound');
const { UPLOAD_ROOT, ensureChequeDir } = require('./services/chequeImageStorage.service');
const healthRouter = require('./routes/health');
const authRouter   = require('./routes/auth');
const suppliersRouter = require('./routes/suppliers');
const productsRouter = require('./routes/products');
const purchaseOrdersRouter = require('./routes/purchaseOrders');
const grnRouter = require('./routes/grn');
const rtsRouter = require('./routes/rts');
const stockRouter = require('./routes/stock');
const openingStockDocumentsRouter = require('./routes/openingStockDocuments');
const productionRouter = require('./routes/production');
const customerCategoriesRouter = require('./routes/customerCategories');
const productCategoriesRouter  = require('./routes/productCategories');
const customersRouter = require('./routes/customers');
const creditSettingsRouter = require('./routes/creditSettings');
const salespersonsRouter = require('./routes/salespersons');
const salesRoutesRouter = require('./routes/salesRoutes');
const shopsRouter = require('./routes/shops');
const loadingSheetsRouter = require('./routes/loadingSheets');
const unloadingsRouter = require('./routes/unloadings');
const salesReferencesRouter = require('./routes/salesReferences');
const invoicesRouter = require('./routes/invoices');
const customerReturnsRouter = require('./routes/customerReturns');
const reportsRouter = require('./routes/reports');
const distributionExpensesRouter = require('./routes/distributionExpenses');
const importsRouter = require('./routes/imports');
const notificationsRouter = require('./routes/notifications');
const dashboardRouter = require('./routes/dashboard');
const usersRouter     = require('./routes/users');
const repRouter       = require('./routes/rep');
const repShopReturnsRouter = require('./routes/repShopReturns');
const adminReceiptsRouter = require('./routes/adminReceipts');
const adminVisitsRouter = require('./routes/adminVisits');
const debitNotesRouter = require('./routes/debitNotes');
const salesReturnUnloadingsRouter = require('./routes/salesReturnUnloadings');
const settingsRouter = require('./routes/settings');
const syncRouter = require('./routes/sync');
const cashHandoversRouter = require('./routes/cashHandovers');
const cashAdvancesRouter = require('./routes/cashAdvances');
const financeRouter = require('./routes/finance');
const pushRouter = require('./routes/push');
const brandingRouter = require('./routes/branding');
const repStockOrdersRouter = require('./routes/repStockOrders');
const { startReminderScheduler } = require('./services/pushNotification.service');

const app = express();

ensureChequeDir();
startReminderScheduler();
app.use('/api/uploads', express.static(path.join(UPLOAD_ROOT)));

// Trust the first proxy (Coolify / nginx reverse proxy)
app.set('trust proxy', 1);

// ─── Security headers (relaxed CSP in development for Vite HMR / devtools) ──
app.use(
  helmet(
    process.env.NODE_ENV === 'production'
      ? {}
      : { contentSecurityPolicy: false }
  )
);

// ─── CORS ───────────────────────────────────────────────────────────────────
app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
  })
);

// ─── Rate limiting ────────────────────────────────────────────────────────────
// Keyed PER USER (not per IP) so field reps sharing a carrier NAT / office Wi-Fi
// don't collectively exhaust one IP's budget. Falls back to IP for unauthenticated
// requests. /health and /sync are exempt — the offline sync worker is bursty by
// design and must never be throttled, or queued mutations get stuck.
const jwt = require('jsonwebtoken');

function rateLimitKey(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const decoded = jwt.decode(authHeader.slice(7));
      if (decoded && decoded.id) return `user:${decoded.id}`;
    } catch {
      // fall through to IP
    }
  }
  return `ip:${req.ip}`;
}

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
  // We supply our own user/IP key; skip the built-in IP-format validation.
  validate: { ip: false },
  message: { success: false, message: 'Too many requests, please try again later.' },
});
app.use('/api/', (req, res, next) => {
  if (req.path.startsWith('/auth')) return next();
  if (req.path.startsWith('/health')) return next();
  if (req.path.startsWith('/branding')) return next();
  if (req.path.startsWith('/sync')) return next();
  return limiter(req, res, next);
});

// ─── Slow-request + 5xx detector ─────────────────────────────────────────────
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    const tag = `${req.method} ${req.originalUrl}`;
    if (ms > 3000) {
      console.warn(`[SLOW REQUEST] ${tag} — ${ms}ms (${res.statusCode})`);
    }
    if (res.statusCode >= 500) {
      const pool = require('./config/db');
      console.error(
        `[5XX] ${tag} — ${res.statusCode} in ${ms}ms | ` +
        `pool total=${pool.totalCount} idle=${pool.idleCount} waiting=${pool.waitingCount}`
      );
    }
  });
  next();
});

// ─── Request logging ─────────────────────────────────────────────────────────
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// ─── Body parsers ────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ─── Routes ──────────────────────────────────────────────────────────────────
app.use('/api/health', healthRouter);
app.use('/api/branding', brandingRouter);
app.use('/api/auth',   authRouter);
app.use('/api/suppliers', suppliersRouter);
app.use('/api/products', productsRouter);
app.use('/api/purchase-orders', purchaseOrdersRouter);
app.use('/api/grn', grnRouter);
app.use('/api/rts', rtsRouter);
app.use('/api/stock', stockRouter);
app.use('/api/opening-stock-documents', openingStockDocumentsRouter);
app.use('/api/production', productionRouter);
app.use('/api/customer-categories', customerCategoriesRouter);
app.use('/api/product-categories', productCategoriesRouter);
app.use('/api/customers', customersRouter);
app.use('/api/system/credit-settings', creditSettingsRouter);
app.use('/api/salespersons', salespersonsRouter);
app.use('/api/sales-routes', salesRoutesRouter);
app.use('/api/shops', shopsRouter);
app.use('/api/loading-sheets', loadingSheetsRouter);
app.use('/api/unloadings', unloadingsRouter);
app.use('/api/sales-references', salesReferencesRouter);
app.use('/api/invoices', invoicesRouter);
app.use('/api/customer-returns', customerReturnsRouter);
app.use('/api/debit-notes', debitNotesRouter);
app.use('/api/sales-return-unloadings', salesReturnUnloadingsRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/distribution-expenses', distributionExpensesRouter);
app.use('/api/imports', importsRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/users',    usersRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/sync', syncRouter);
app.use('/api/push', pushRouter);
// More specific /api/rep/* routes MUST mount before /api/rep — otherwise repRouter's
// authorize('sales_rep','agent') runs for /shop-returns and admins get 403.
app.use('/api/rep-stock-orders', repStockOrdersRouter);
app.use('/api/rep/shop-returns', repShopReturnsRouter);
// Alias: some clients / older builds called the singular path
app.use('/api/rep/shop-return', repShopReturnsRouter);
app.use('/api/rep',      repRouter);
app.use('/api/admin/receipts', adminReceiptsRouter);
app.use('/api/admin/visits', adminVisitsRouter);
app.use('/api',          cashHandoversRouter);
app.use('/api',          cashAdvancesRouter);
app.use('/api',          financeRouter);

// ─── 404 handler ─────────────────────────────────────────────────────────────
app.use(notFound);

// ─── Global error handler ────────────────────────────────────────────────────
app.use(errorHandler);

module.exports = app;
