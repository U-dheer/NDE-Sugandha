const { Router } = require('express');

const authenticate  = require('../middleware/authenticate');
const authorize     = require('../middleware/authorize');
const { getSummary } = require('../controllers/dashboard.controller');
const { getInvoiceCancellations } = require('../controllers/repInvoice.controller');

async function getPreorderCancellations(req, res, next) {
  try {
    const pool = require('../config/db');
    const { rows } = await pool.query(
      `SELECT al.id, al.created_at, al.details,
              u.full_name AS cancelled_by, u.username, r.name AS cancelled_by_role
       FROM activity_log al
       LEFT JOIN users u ON u.id = al.user_id
       LEFT JOIN roles r ON r.id = u.role_id
       WHERE al.action = 'preorder_cancelled'
       ORDER BY al.created_at DESC
       LIMIT 200`
    );
    return res.json({ success: true, cancellations: rows });
  } catch (err) { next(err); }
}

const router = Router();
router.use(authenticate);
router.get('/summary', getSummary);
router.get('/invoice-cancellations',   authorize('admin', 'super_admin', 'accountant'), getInvoiceCancellations);
router.get('/preorder-cancellations',  authorize('admin', 'super_admin', 'accountant'), getPreorderCancellations);

module.exports = router;
