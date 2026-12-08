const pool = require('../config/db');
const expenseService = require('../services/distributionExpense.service');
const { getSalespersonIdByUserId } = require('../services/invoiceGeneration.service');

async function listExpenses(req, res, next) {
  try {
    const { startDate, endDate, routeId, status } = req.query;
    let salespersonId = null;
    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      salespersonId = await getSalespersonIdByUserId(req.user.id);
      if (!salespersonId) {
        return res.json({ success: true, expenses: [] });
      }
    } else if (req.query.salespersonId != null) {
      const s = parseInt(req.query.salespersonId, 10);
      if (Number.isFinite(s) && s > 0) salespersonId = s;
    }

    const rows = await expenseService.listExpenses({
      startDate: startDate || null,
      endDate: endDate || null,
      salespersonId,
      routeId: routeId != null ? parseInt(routeId, 10) : null,
      status: status || null,
    });
    return res.json({ success: true, expenses: rows });
  } catch (err) {
    next(err);
  }
}

async function createExpense(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let salespersonId = req.body.salespersonId != null ? parseInt(req.body.salespersonId, 10) : null;
    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      const sp = await getSalespersonIdByUserId(req.user.id, client);
      if (!sp) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'No salesperson profile' });
      }
      salespersonId = sp;
    }
    if (!salespersonId) {
      // Admin/accountant: derive from the selected route's assigned salesperson
      const { rows: routeRows } = await client.query(
        'SELECT assigned_salesperson_id FROM sales_routes WHERE id = $1',
        [parseInt(req.body.routeId, 10)]
      );
      const derived = routeRows[0]?.assigned_salesperson_id;
      if (!derived) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Route has no assigned salesperson' });
      }
      salespersonId = derived;
    }

    const row = await expenseService.createExpense({
      client,
      salespersonId,
      routeId: parseInt(req.body.routeId, 10),
      expenseDate: req.body.expenseDate,
      expenseType: req.body.expenseType,
      amount: parseFloat(req.body.amount),
      notes: req.body.notes,
      userId: req.user.id,
      status: 'pending',
    });
    await client.query('COMMIT');
    return res.status(201).json({ success: true, expense: row });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function approveExpense(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    const row = await expenseService.reviewExpense({
      client,
      id,
      reviewerUserId: req.user.id,
      status: 'approved',
    });
    await client.query('COMMIT');
    return res.json({ success: true, expense: row });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function rejectExpense(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    const row = await expenseService.reviewExpense({
      client,
      id,
      reviewerUserId: req.user.id,
      status: 'rejected',
      rejectionReason: req.body.rejectionReason,
    });
    await client.query('COMMIT');
    return res.json({ success: true, expense: row });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  listExpenses,
  createExpense,
  approveExpense,
  rejectExpense,
};
