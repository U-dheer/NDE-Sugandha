const financeChequesService = require('../services/financeCheques.service');
const financeDashboardService = require('../services/financeDashboard.service');
const financeBanksService = require('../services/financeBanks.service');
const bankDepositsService = require('../services/bankDeposits.service');
const financeReconciliationService = require('../services/financeReconciliation.service');
const { clearPdcs, bouncePdc } = require('../services/pdcLifecycle.service');
const { buildPdfTable, buildXlsxBuffer } = require('../services/reportExport.service');

function pickFormat(req) {
  const f = req.query.format;
  return f === 'pdf' || f === 'xlsx' ? f : 'json';
}

async function listCheques(req, res, next) {
  try {
    const cheques = await financeChequesService.listCheques(req.query);
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, cheques });

    const rows = financeChequesService.mapExportRows(cheques);
    const cols = financeChequesService.EXPORT_COLUMNS;
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Cheque Register', cols, rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="cheque-register.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Cheques', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="cheque-register.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

async function getChequeDetail(req, res, next) {
  try {
    const data = await financeChequesService.getChequeDetail(parseInt(req.params.id, 10));
    return res.json({ success: true, ...data });
  } catch (err) { next(err); }
}

async function getBankingSchedule(req, res, next) {
  try {
    const data = await financeChequesService.getBankingSchedule(req.query);
    return res.json({ success: true, ...data });
  } catch (err) { next(err); }
}

async function listReturnCheques(req, res, next) {
  try {
    const cheques = await financeChequesService.listReturnCheques(req.query);
    return res.json({ success: true, cheques });
  } catch (err) { next(err); }
}

async function listReturnSettlements(req, res, next) {
  try {
    const settlements = await financeChequesService.listReturnSettlements(req.query);
    return res.json({ success: true, settlements });
  } catch (err) { next(err); }
}

async function clearCheques(req, res, next) {
  try {
    const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
    if (!ids.length) {
      return res.status(400).json({ success: false, message: 'ids array required' });
    }
    const warnings = await financeChequesService.handoverWarningsForIds(ids);
    const cheques = await clearPdcs(ids, req.user.id);
    return res.json({
      success: true,
      message: `${cheques.length} cheque(s) cleared`,
      cheques,
      warnings,
    });
  } catch (err) { next(err); }
}

async function bounceCheque(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const cheque = await bouncePdc(id, req.user.id);
    return res.json({ success: true, message: 'Cheque marked as returned/bounced', cheque });
  } catch (err) { next(err); }
}

async function getDashboard(req, res, next) {
  try {
    const data = await financeDashboardService.getDashboard();
    return res.json({ success: true, ...data });
  } catch (err) { next(err); }
}

async function listBanks(req, res, next) {
  try {
    const activeOnly = req.query.activeOnly !== 'false';
    const banks = await financeBanksService.listBanks({ activeOnly });
    return res.json({ success: true, banks });
  } catch (err) { next(err); }
}

async function createBank(req, res, next) {
  try {
    const bank = await financeBanksService.createBank({
      name: req.body.name,
      accountNumber: req.body.accountNumber,
      branch: req.body.branch,
    });
    return res.status(201).json({ success: true, bank });
  } catch (err) { next(err); }
}

async function updateBank(req, res, next) {
  try {
    const bank = await financeBanksService.updateBank(parseInt(req.params.id, 10), {
      name: req.body.name,
      accountNumber: req.body.accountNumber,
      branch: req.body.branch,
      isActive: req.body.isActive,
    });
    return res.json({ success: true, bank });
  } catch (err) { next(err); }
}

async function listDeposits(req, res, next) {
  try {
    const deposits = await bankDepositsService.listDeposits(req.query);
    return res.json({ success: true, deposits });
  } catch (err) { next(err); }
}

async function getDepositDetail(req, res, next) {
  try {
    const data = await bankDepositsService.getDepositDetail(parseInt(req.params.id, 10));
    return res.json({ success: true, ...data });
  } catch (err) { next(err); }
}

async function createDeposit(req, res, next) {
  try {
    const data = await bankDepositsService.createDeposit({
      bankId: parseInt(req.body.bankId, 10),
      depositDate: req.body.depositDate,
      referenceNo: req.body.referenceNo,
      notes: req.body.notes,
      chequeIds: req.body.chequeIds,
      userId: req.user.id,
    });
    return res.status(201).json({
      success: true,
      message: 'Deposit slip created',
      ...data,
    });
  } catch (err) { next(err); }
}

async function getReconciliation(req, res, next) {
  try {
    const data = await financeReconciliationService.getReconciliation(req.query);
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, ...data });

    const cols = [
      { key: 'cheque_date', label: 'Cheque Date' },
      { key: 'cheque_number', label: 'Cheque #' },
      { key: 'bank', label: 'Bank' },
      { key: 'shop_name', label: 'Shop' },
      { key: 'face_amount', label: 'Amount' },
      { key: 'status', label: 'Status' },
      { key: 'reconciliation', label: 'Reconciliation' },
      { key: 'deposit_number', label: 'Deposit Slip' },
      { key: 'handover_status', label: 'Handover' },
    ];
    const rows = data.items.map((r) => ({
      ...r,
      shop_name: r.shop_name || r.customer_name || '',
      deposit_number: r.deposit_number || '',
      handover_status: r.handover_status || '',
    }));

    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Deposit Reconciliation', cols, rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="deposit-reconciliation.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Reconciliation', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="deposit-reconciliation.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

module.exports = {
  listCheques,
  getChequeDetail,
  getBankingSchedule,
  listReturnCheques,
  listReturnSettlements,
  clearCheques,
  bounceCheque,
  getDashboard,
  listBanks,
  createBank,
  updateBank,
  listDeposits,
  getDepositDetail,
  createDeposit,
  getReconciliation,
};
