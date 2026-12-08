const { Router } = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const { listAdminVisits } = require('../controllers/repVisit.controller');

const router = Router();
router.use(authenticate);
router.use(authorize('admin', 'super_admin'));

// GET /api/admin/visits — owners/admins view any rep's geo-tagged visits
router.get('/', listAdminVisits);

module.exports = router;
