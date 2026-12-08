const dashboardService = require('../services/dashboard.service');
const { getAdminDashboard } = require('../services/dashboard.admin.service');

async function getSummary(req, res, next) {
  try {
    const summary = await dashboardService.getDashboardSummary(req.user.id, req.user.role);
    return res.json({ success: true, summary });
  } catch (err) {
    next(err);
  }
}

async function getAdmin(req, res, next) {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin access required' });
    }
    const summary = await getAdminDashboard(req.user.id, req.user.role);
    return res.json({ success: true, summary });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getSummary,
  getAdmin,
};
