const {
  KPI_DEFS,
  PERIODS,
  getTargetsForSalesperson,
  saveTargetsForSalesperson,
  getRepKpiDashboard,
  getDailyAchievementMatrix,
} = require('../services/repKpiTargets.service');

async function getSalespersonKpiTargets(req, res, next) {
  try {
    const salespersonId = parseInt(req.params.id, 10);
    const targets = await getTargetsForSalesperson(salespersonId);
    return res.json({ success: true, targets, definitions: KPI_DEFS, periods: PERIODS });
  } catch (err) {
    next(err);
  }
}

async function updateSalespersonKpiTargets(req, res, next) {
  try {
    const salespersonId = parseInt(req.params.id, 10);
    const { period, targets } = req.body;
    if (!period || !PERIODS.includes(period)) {
      return res.status(400).json({ success: false, message: 'period must be daily, weekly, or monthly' });
    }
    const saved = await saveTargetsForSalesperson(
      salespersonId,
      period,
      targets,
      req.user.id
    );
    return res.json({ success: true, targets: saved, message: 'KPI targets saved' });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function getRepKpiAchievements(req, res, next) {
  try {
    const period = String(req.query.period || 'daily').toLowerCase();
    if (!PERIODS.includes(period)) {
      return res.status(400).json({ success: false, message: 'Invalid period' });
    }
    const data = await getRepKpiDashboard({
      userId: req.user.id,
      period,
      asOfDate: req.query.date,
    });
    return res.json({ success: true, ...data, definitions: KPI_DEFS });
  } catch (err) {
    next(err);
  }
}

async function getSalespersonKpiAchievements(req, res, next) {
  try {
    const salespersonId = parseInt(req.params.id, 10);
    const period = String(req.query.period || 'daily').toLowerCase();
    if (!PERIODS.includes(period)) {
      return res.status(400).json({ success: false, message: 'Invalid period' });
    }
    const data = await getRepKpiDashboard({ salespersonId, period, asOfDate: req.query.date });
    return res.json({ success: true, ...data, definitions: KPI_DEFS });
  } catch (err) {
    next(err);
  }
}

async function getKpiDailyMatrix(req, res, next) {
  try {
    const salespersonId = parseInt(req.params.id, 10);
    const month = String(req.query.month || '').trim();
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ success: false, message: 'month must be YYYY-MM' });
    }
    const data = await getDailyAchievementMatrix(salespersonId, month);
    return res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getSalespersonKpiTargets,
  updateSalespersonKpiTargets,
  getRepKpiAchievements,
  getSalespersonKpiAchievements,
  getKpiDailyMatrix,
};
