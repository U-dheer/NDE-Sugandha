const pool = require('../config/db');
const { SETTINGS_KEY_GRACE } = require('../services/customerCredit.service');
const { SETTINGS_KEY_SETTLEMENT } = require('../services/creditNoteSettlement.service');

const SETTINGS_KEY_DISCOUNT_CAP = 'default_max_additional_discount_percent';
const DEFAULT_DISCOUNT_CAP = 5;

async function getCreditSettings(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT key, value, updated_at FROM system_settings WHERE key = ANY($1::text[])`,
      [[SETTINGS_KEY_GRACE, SETTINGS_KEY_SETTLEMENT, SETTINGS_KEY_DISCOUNT_CAP]]
    );
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    const graceRow   = byKey[SETTINGS_KEY_GRACE];
    const settleRow  = byKey[SETTINGS_KEY_SETTLEMENT];
    const discCapRow = byKey[SETTINGS_KEY_DISCOUNT_CAP];
    const grace    = graceRow   ? parseInt(graceRow.value, 10)  : 0;
    const discCap  = discCapRow ? parseFloat(discCapRow.value)   : DEFAULT_DISCOUNT_CAP;
    const order    = settleRow?.value === 'last_bill_first' ? 'last_bill_first' : 'first_bill_first';
    return res.json({
      success: true,
      settings: {
        invoice_overdue_grace_days:           Number.isFinite(grace) && grace >= 0 ? grace : 0,
        credit_note_settlement_order:         order,
        default_max_additional_discount_percent: Number.isFinite(discCap) && discCap >= 0 ? discCap : DEFAULT_DISCOUNT_CAP,
        updated_at: graceRow?.updated_at || settleRow?.updated_at || discCapRow?.updated_at,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function updateCreditSettings(req, res, next) {
  try {
    const { invoiceOverdueGraceDays, creditNoteSettlementOrder, defaultMaxAdditionalDiscountPercent } = req.body;
    if (invoiceOverdueGraceDays === undefined && creditNoteSettlementOrder === undefined && defaultMaxAdditionalDiscountPercent === undefined) {
      return res.status(422).json({
        success: false,
        message: 'Provide at least one setting to update',
      });
    }

    if (invoiceOverdueGraceDays !== undefined) {
      const n = parseInt(invoiceOverdueGraceDays, 10);
      if (!Number.isFinite(n) || n < 0 || n > 3650) {
        return res.status(422).json({ success: false, message: 'invoiceOverdueGraceDays must be 0–3650' });
      }
      await pool.query(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [SETTINGS_KEY_GRACE, String(n)]
      );
    }

    if (creditNoteSettlementOrder !== undefined) {
      const o = String(creditNoteSettlementOrder).toLowerCase();
      if (o !== 'first_bill_first' && o !== 'last_bill_first') {
        return res.status(422).json({
          success: false,
          message: 'creditNoteSettlementOrder must be first_bill_first or last_bill_first',
        });
      }
      await pool.query(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [SETTINGS_KEY_SETTLEMENT, o]
      );
    }

    if (defaultMaxAdditionalDiscountPercent !== undefined) {
      const v = parseFloat(defaultMaxAdditionalDiscountPercent);
      if (!Number.isFinite(v) || v < 0 || v > 100) {
        return res.status(422).json({ success: false, message: 'defaultMaxAdditionalDiscountPercent must be 0–100' });
      }
      await pool.query(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [SETTINGS_KEY_DISCOUNT_CAP, String(v)]
      );
    }

    const fresh = await pool.query(
      `SELECT key, value FROM system_settings WHERE key = ANY($1::text[])`,
      [[SETTINGS_KEY_GRACE, SETTINGS_KEY_SETTLEMENT, SETTINGS_KEY_DISCOUNT_CAP]]
    );
    const byKey   = Object.fromEntries(fresh.rows.map((r) => [r.key, r.value]));
    const grace   = parseInt(byKey[SETTINGS_KEY_GRACE] ?? '0', 10);
    const order   = byKey[SETTINGS_KEY_SETTLEMENT] === 'last_bill_first' ? 'last_bill_first' : 'first_bill_first';
    const discCap = parseFloat(byKey[SETTINGS_KEY_DISCOUNT_CAP] ?? String(DEFAULT_DISCOUNT_CAP));

    return res.json({
      success: true,
      message: 'Settings updated',
      settings: {
        invoice_overdue_grace_days:              Number.isFinite(grace) && grace >= 0 ? grace : 0,
        credit_note_settlement_order:            order,
        default_max_additional_discount_percent: Number.isFinite(discCap) ? discCap : DEFAULT_DISCOUNT_CAP,
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getCreditSettings, updateCreditSettings, SETTINGS_KEY_DISCOUNT_CAP, DEFAULT_DISCOUNT_CAP };
