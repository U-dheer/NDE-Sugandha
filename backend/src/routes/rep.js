const { Router } = require('express');
const multer = require('multer');
const { body, query, param } = require('express-validator');

const authenticate  = require('../middleware/authenticate');
const authorize     = require('../middleware/authorize');
const validate      = require('../middleware/validate');
const idempotency   = require('../middleware/idempotency');
const {
  getShopAdvance,
  getRepProducts,
  getRepPriceList,
  createRepInvoice,
  uploadChequeImage,
  getRepDashboard,
  getRepEod,
  getAdminRepReport,
  postReceiptsSettlement,
  cancelRepInvoice,
  getRepReceipt,
} = require('../controllers/repInvoice.controller');
const { getRepKpiAchievements } = require('../controllers/repKpiTargets.controller');
const { getRepMonthlySummary } = require('../controllers/reports.controller');
const {
  listReminders,
  createReminder,
  updateReminder,
  deleteReminder,
} = require('../controllers/repReminders.controller');
const { listNotes, createNote, deleteNote } = require('../controllers/repNotes.controller');
const { checkIn, checkOut, listVisits } = require('../controllers/repVisit.controller');
const { createAdjustment, listAdjustments } = require('../controllers/repAdjustments.controller');
const {
  listMissedCalls,
  createMissedCall,
  resolveMissedCall,
  deleteMissedCall,
  adminListMissedCalls,
  adminResolveMissedCall,
} = require('../controllers/repMissedCalls.controller');
const {
  listBackdateRequests,
  approveBackdate,
  rejectBackdate,
} = require('../controllers/repReceiptBackdate.controller');
const {
  CHEQUE_DIR,
  ensureChequeDir,
  randomFilename,
} = require('../services/chequeImageStorage.service');

const router = Router();
router.use(authenticate);

// ── Admin/accountant routes ──────────────────────────────────────────────
// Registered before the blanket sales_rep/agent gate below, since router.use()
// middleware short-circuits with its own 403 before any later route-specific
// authorize() can run otherwise.
router.get('/admin-report', authorize('admin', 'super_admin', 'accountant'), getAdminRepReport);

// Admin missed calls — view all reps
router.get('/admin/missed-calls', authorize('admin', 'super_admin', 'accountant'), adminListMissedCalls);
router.patch('/admin/missed-calls/:id/resolve', authorize('admin', 'super_admin', 'accountant'), [param('id').isInt({ min: 1 })], validate, adminResolveMissedCall);

// Admin receipt backdate approvals
router.get('/admin/backdate-requests', authorize('admin', 'super_admin', 'accountant'), listBackdateRequests);
router.post('/admin/backdate-requests/:id/approve', authorize('admin', 'super_admin', 'accountant'), [param('id').isInt({ min: 1 })], validate, approveBackdate);
router.post('/admin/backdate-requests/:id/reject',  authorize('admin', 'super_admin', 'accountant'), [param('id').isInt({ min: 1 })], validate, rejectBackdate);

router.get(
  '/adjustments',
  authorize('admin', 'super_admin', 'accountant'),
  [
    query('entityType').isIn(['receipt', 'return']),
    query('entityId').isInt({ min: 1 }),
  ],
  validate,
  listAdjustments
);
router.post(
  '/adjustments',
  authorize('admin', 'super_admin', 'accountant'),
  [
    body('entityType').isIn(['receipt', 'return']),
    body('entityId').isInt({ min: 1 }),
    body('adjustmentAmount').isFloat({ min: -999999999, max: 999999999 }).custom((v) => Number(v) !== 0).withMessage('adjustmentAmount must be non-zero'),
    body('reason').trim().notEmpty().withMessage('Reason is required'),
  ],
  validate,
  createAdjustment
);

router.use(authorize('sales_rep', 'agent'));

ensureChequeDir();
const chequeImageMulter = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      ensureChequeDir();
      cb(null, CHEQUE_DIR);
    },
    filename: (req, file, cb) => cb(null, randomFilename(file.originalname)),
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = file.mimetype && /^image\/(jpeg|png|gif|webp)$/i.test(file.mimetype);
    if (!ok) {
      return cb(new Error('Only image files are allowed (JPEG, PNG, GIF, WebP)'));
    }
    cb(null, true);
  },
});

function chequeImageUploadMiddleware(req, res, next) {
  chequeImageMulter.single('image')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ success: false, message: 'Image must be 2 MB or smaller' });
    }
    return res.status(400).json({ success: false, message: err.message || 'Upload failed' });
  });
}

// GET /api/rep/receipts/:id — receipt detail for reprint (own receipts only)
router.get('/receipts/:id', [param('id').isInt({ min: 1 })], validate, getRepReceipt);

// GET /api/rep/dashboard — daily summary for the logged-in rep
router.get('/dashboard', getRepDashboard);

// GET /api/rep/eod — end-of-day full report
router.get('/eod', getRepEod);

// GET /api/rep/admin-report — admin view of any rep's daily report
router.get('/admin-report', authorize('admin', 'super_admin', 'accountant'), getAdminRepReport);
// GET /api/rep/monthly-summary — full monthly rep summary (sales, collection, outstanding, returns, handovers)
router.get(
  '/monthly-summary',
  [
    query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getRepMonthlySummary,
);

// GET /api/rep/shops/:shopId/advance — customer advance credit balance
router.get('/shops/:shopId/advance', getShopAdvance);

// GET /api/rep/products — products with rep stock levels
router.get('/products', getRepProducts);

// GET /api/rep/price-list — MRP or category billing prices (read-only)
router.get('/price-list', getRepPriceList);

// GET /api/rep/kpi-achievements — targets vs actuals for logged-in rep
router.get('/kpi-achievements', getRepKpiAchievements);

// POST /api/rep/cheque-image — store cheque photo (max 2MB, images only); returns { path } for invoice payload
router.post('/cheque-image', chequeImageUploadMiddleware, uploadChequeImage);

// POST /api/rep/invoice — atomic create-draft + submit in one transaction
router.post(
  '/invoice',
  [
    body('shopId').isInt({ min: 1 }),
    body('visitDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    body('nextVisitDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.quantity').isFloat({ gt: 0 }),
    body('items.*.unitPrice').optional({ nullable: true }).isFloat({ min: 0 }),
    body('payments').optional().isObject(),
    body('payments.cash').optional({ nullable: true }).isFloat({ min: 0 }),
    body('payments.return').optional({ nullable: true }).isFloat({ min: 0 }),
    body('payments.cheque').optional({ nullable: true }).isObject(),
    body('payments.cheque.amount').optional({ nullable: true }).isFloat({ min: 0.01 }),
    body('payments.cheque.chequeNo').optional({ nullable: true }).isString(),
    body('payments.cheque.bank').optional({ nullable: true }).isString(),
    body('payments.cheque.chequeDate').optional({ nullable: true }).matches(/^\d{4}-\d{2}-\d{2}$/),
    body('payments.cheque.imagePath').optional({ nullable: true }).isString(),
    body('dueDate').optional({ nullable: true }).matches(/^\d{4}-\d{2}-\d{2}$/),
    body('additionalDiscountPct').optional({ nullable: true }).isFloat({ min: 0, max: 100 }),
    body('items.*.extraDiscountPercent').optional({ nullable: true }).isFloat({ min: 0, max: 100 }),
    body('settleInvoiceIds').optional({ nullable: true }).isArray(),
    body('settleInvoiceIds.*').optional().isInt({ min: 1 }),
    body('excludeInvoiceIds').optional({ nullable: true }).isArray(),
    body('excludeInvoiceIds.*').optional().isInt({ min: 1 }),
    body('applyToNewInvoice').optional().isBoolean(),
    body('changeDisposition').optional().isIn(['change', 'advance']),
    body('customBillNumber').optional({ nullable: true }).isString().isLength({ max: 100 }),
    body('isPreOrder').optional().isBoolean(),
  ],
  validate,
  idempotency,
  createRepInvoice
);

// POST /api/rep/shops/:shopId/receipts-settlement — allocate to open invoices (no new invoice)
router.post(
  '/shops/:shopId/receipts-settlement',
  [
    body('payments').isObject(),
    body('payments.cash').optional({ nullable: true }).isFloat({ min: 0 }),
    body('payments.return').optional({ nullable: true }).isFloat({ min: 0 }),
    body('payments.cheque').optional({ nullable: true }).isObject(),
    body('payments.cheque.amount').optional({ nullable: true }).isFloat({ min: 0.01 }),
    body('payments.cheque.chequeNo').optional({ nullable: true }).isString(),
    body('payments.cheque.bank').optional({ nullable: true }).isString(),
    body('payments.cheque.chequeDate').optional({ nullable: true }).matches(/^\d{4}-\d{2}-\d{2}$/),
    body('payments.cheque.imagePath').optional({ nullable: true }).isString(),
    body('nextVisitDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    body('settleInvoiceIds').optional({ nullable: true }).isArray(),
    body('settleInvoiceIds.*').optional().isInt({ min: 1 }),
    body('excludeInvoiceIds').optional({ nullable: true }).isArray(),
    body('excludeInvoiceIds.*').optional().isInt({ min: 1 }),
    body('changeDisposition').optional().isIn(['change', 'advance']),
  ],
  validate,
  idempotency,
  postReceiptsSettlement
);

// POST /api/rep/invoices/:id/cancel — cancel own invoice within 24 h (requires reason)
router.post(
  '/invoices/:id/cancel',
  [body('reason').trim().notEmpty().withMessage('Reason is required')],
  validate,
  idempotency,
  cancelRepInvoice
);

// Reminder routes — reps manage their own reminders
router.get('/reminders', listReminders);
router.post(
  '/reminders',
  [body('title').trim().notEmpty(), body('reminderDate').matches(/^\d{4}-\d{2}-\d{2}$/)],
  validate,
  createReminder
);
router.patch(
  '/reminders/:id',
  [
    body('isDone').optional().isBoolean(),
    body('title').optional().trim().notEmpty(),
    body('reminderDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  ],
  validate,
  updateReminder
);
router.delete('/reminders/:id', deleteReminder);

// GET /api/rep/visits — geo-tagged visit log for the logged-in rep (?shopId=&from=&to=)
router.get('/visits', listVisits);

// POST /api/rep/shops/:shopId/check-in — capture GPS on arrival at a shop
router.post(
  '/shops/:shopId/check-in',
  [
    param('shopId').isInt({ min: 1 }),
    body('lat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }),
    body('lng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }),
    body('accuracy').optional({ nullable: true }).isFloat({ min: 0 }),
    body('withinGeofence').optional().isBoolean(),
    body('geofenceRadius').optional({ nullable: true }).isInt({ min: 1, max: 5000 }),
  ],
  validate,
  checkIn
);

// POST /api/rep/shops/:shopId/check-out — capture GPS on departure
router.post(
  '/shops/:shopId/check-out',
  [
    param('shopId').isInt({ min: 1 }),
    body('lat').optional({ nullable: true }).isFloat({ min: -90, max: 90 }),
    body('lng').optional({ nullable: true }).isFloat({ min: -180, max: 180 }),
    body('accuracy').optional({ nullable: true }).isFloat({ min: 0 }),
  ],
  validate,
  checkOut
);
// Missed calls
router.get('/missed-calls', listMissedCalls);
router.post('/missed-calls', [body('shopName').trim().notEmpty().withMessage('Shop name is required'), body('shopId').optional({ nullable: true }).isInt({ min: 1 }), body('notes').optional({ nullable: true }).isString(), body('calledAt').optional({ nullable: true }).isISO8601()], validate, createMissedCall);
router.patch('/missed-calls/:id/resolve', [param('id').isInt({ min: 1 })], validate, resolveMissedCall);
router.delete('/missed-calls/:id', [param('id').isInt({ min: 1 })], validate, deleteMissedCall);

// Notes (personal / to-admin / shop-linked)
router.get('/notes', listNotes);
router.post(
  '/notes',
  [
    body('type').isIn(['personal', 'admin', 'shop']),
    body('content').trim().notEmpty().withMessage('Content is required'),
    body('shopId').optional({ nullable: true }).isInt({ min: 1 }),
  ],
  validate,
  createNote
);
router.delete('/notes/:id', deleteNote);

module.exports = router;
