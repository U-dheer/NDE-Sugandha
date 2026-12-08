const pool = require('../config/db');
const {
  getSalespersonIdByUserId,
} = require('../services/invoiceGeneration.service');
const { SETTINGS_KEY_DISCOUNT_CAP, DEFAULT_DISCOUNT_CAP } = require('./creditSettings.controller');
const { createRepInvoiceTx } = require('../services/repInvoiceCreate.service');
const { createReceiptsSettlementTx } = require('../services/receiptsSettlement.service');

function r2(x) { return Math.round(Number(x) * 100) / 100; }

async function getShopAdvance(req, res, next) {
  try {
    const shopId = parseInt(req.params.shopId, 10);
    const { rows } = await pool.query(
      `SELECT c.advance_balance
         FROM shops s JOIN customers c ON c.id = s.customer_id
        WHERE s.id = $1 AND s.is_active = TRUE`,
      [shopId]
    );
    return res.json({ advance_balance: Number(rows[0]?.advance_balance ?? 0) });
  } catch (err) { next(err); }
}

async function getRepProducts(req, res, next) {
  try {
    const { shopId, preOrder } = req.query;

    const { rows: spRows } = await pool.query(
      `SELECT id FROM salespersons WHERE user_id = $1 AND is_active = TRUE`,
      [req.user.id]
    );
    const spId = spRows[0]?.id ?? null;

    // Resolve customer category for billing prices
    let categoryId = null;
    if (shopId) {
      const { rows: shopRows } = await pool.query(
        `SELECT c.category_id FROM shops s JOIN customers c ON c.id = s.customer_id WHERE s.id = $1 AND s.is_active = TRUE`,
        [parseInt(shopId, 10)]
      );
      categoryId = shopRows[0]?.category_id ?? null;
    }

    // Resolve which stock pool this rep bills from (van → 'rep', pre → 'rep_pre')
    let billingStoreType = 'rep';
    if (spId) {
      const { rows: bsRows } = await pool.query(
        `SELECT COALESCE(billing_store, 'van') AS billing_store FROM salespersons WHERE id = $1`,
        [spId]
      );
      billingStoreType = bsRows[0]?.billing_store === 'pre' ? 'rep_pre' : 'rep';
    }

    const params = [];
    let stockSelect = `0::numeric AS rep_stock`;
    let stockJoin   = '';

    if (spId) {
      params.push(spId);           // $1 = salesperson_id
      params.push(billingStoreType); // $2 = store_type ('rep' or 'rep_pre')
      stockSelect = `COALESCE(sb_agg.total_stock, 0) AS rep_stock`;
      stockJoin   = `
        LEFT JOIN (
          SELECT product_id, SUM(qty_available) AS total_stock
          FROM stock_batches
          WHERE store_type = $2 AND salesperson_id = $1 AND qty_available > 0
          GROUP BY product_id
        ) sb_agg ON sb_agg.product_id = p.id
      `;
    }

    let billingSelect = `0::numeric AS billing_price`;
    let billingJoin   = '';
    if (categoryId) {
      params.push(categoryId);
      billingSelect = `COALESCE(pcp.billing_price, 0)::numeric AS billing_price`;
      billingJoin   = `LEFT JOIN product_category_prices pcp ON pcp.product_id = p.id AND pcp.category_id = $${params.length}`;
    }

    const { rows } = await pool.query(
      `SELECT p.id, p.name, p.sku,
              CASE WHEN p.default_selling_price > 0 THEN p.default_selling_price
                   ELSE COALESCE(p.retail_price, 0) END AS default_selling_price,
              COALESCE(p.retail_price, 0) AS retail_price,
              COALESCE(p.discount, 0) AS discount,
              p.case_size,
              p.category AS category_id, p.category AS category_name,
              ${stockSelect},
              ${billingSelect}
       FROM products p
       ${stockJoin}
       ${billingJoin}
       WHERE p.is_active = TRUE ${preOrder === 'true' ? '' : 'AND p.is_finished_good = TRUE'}
       ORDER BY p.sku ASC`,
      params
    );

    const { rows: capRows } = await pool.query(
      `SELECT value FROM system_settings WHERE key = $1`,
      [SETTINGS_KEY_DISCOUNT_CAP]
    );
    const systemDiscountCap = capRows.length
      ? parseFloat(capRows[0].value)
      : DEFAULT_DISCOUNT_CAP;

    // Attach free issue tiers for this customer category
    if (categoryId && rows.length) {
      const productIds = rows.map((p) => p.id);
      const { rows: fiRows } = await pool.query(
        `SELECT product_id, tier1_qty, tier1_free, tier2_qty, tier2_free
         FROM product_free_issues
         WHERE category_id = $1 AND product_id = ANY($2)`,
        [categoryId, productIds]
      );
      const fiMap = new Map(fiRows.map((r) => [r.product_id, r]));
      rows.forEach((p) => {
        const fi = fiMap.get(p.id);
        p.free_issue = fi
          ? { tier1Qty: fi.tier1_qty, tier1Free: fi.tier1_free, tier2Qty: fi.tier2_qty, tier2Free: fi.tier2_free }
          : null;
      });
    }

    return res.json({ success: true, products: rows, systemDiscountCap });
  } catch (err) {
    next(err);
  }
}

async function createRepInvoice(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const result = await createRepInvoiceTx({
      client,
      user: req.user,
      body: req.body,
    });

    await client.query('COMMIT');

    return res.status(201).json({
      success: true,
      ...result,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message, details: err.details });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function uploadChequeImage(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No image file' });
    }
    const rel = `cheque-images/${req.file.filename}`;
    return res.json({ success: true, path: rel });
  } catch (err) {
    next(err);
  }
}

async function getRepDashboard(req, res, next) {
  try {
    const { rows: spRows } = await pool.query(
      `SELECT id, rep_number FROM salespersons WHERE user_id = $1 AND is_active = TRUE LIMIT 1`,
      [req.user.id]
    );
    const spId = spRows[0]?.id ?? null;
    const repNumber = spRows[0]?.rep_number ?? null;
    if (!spId) return res.json({ success: true, hasRoute: false });

    const today = new Date().toISOString().slice(0, 10);

    const [todayShopsRes, invoicesTodayRes, collectionsRes, vanStockRes, preOrdersRes] = await Promise.all([
      // Shops due today or overdue in this rep's routes
      pool.query(
        `SELECT sh.id, sh.shop_number, sh.name, sh.address, sh.next_visit_date,
                c.name AS customer_name, sr.name AS route_name, sr.id AS route_id
         FROM shops sh
         JOIN customers c ON c.id = sh.customer_id
         JOIN sales_routes sr ON sr.id = sh.route_id
         WHERE sr.assigned_salesperson_id = $1
           AND sh.is_active = TRUE
           AND sh.next_visit_date IS NOT NULL
           AND sh.next_visit_date <= $2
         ORDER BY sh.next_visit_date ASC, sh.name ASC`,
        [spId, today]
      ),
      // Invoices created today via this rep's shops
      pool.query(
        `SELECT ci.id, ci.invoice_number, ci.total_amount, ci.balance_due,
                ci.payment_type, ci.status, c.name AS customer_name, sh.name AS shop_name
         FROM customer_invoices ci
         JOIN shops sh ON sh.id = ci.shop_id
         JOIN sales_routes sr ON sr.id = sh.route_id
         JOIN customers c ON c.id = ci.customer_id
         WHERE sr.assigned_salesperson_id = $1
           AND ci.invoice_date::date = $2
         ORDER BY ci.id DESC`,
        [spId, today]
      ),
      // Collections today — from amount_paid on invoices (no separate payments table)
      pool.query(
        `SELECT
           COALESCE(SUM(CASE WHEN ci.payment_type='cash'   THEN ci.amount_paid ELSE 0 END), 0) AS cash_collected,
           COALESCE(SUM(CASE WHEN ci.payment_type='cheque' THEN ci.amount_paid ELSE 0 END), 0) AS cheque_collected,
           COUNT(DISTINCT ci.id) FILTER (WHERE ci.amount_paid > 0) AS invoice_count
         FROM customer_invoices ci
         JOIN shops sh ON sh.id = ci.shop_id
         JOIN sales_routes sr ON sr.id = sh.route_id
         WHERE sr.assigned_salesperson_id = $1
           AND ci.invoice_date::date = $2
           AND ci.amount_paid > 0`,
        [spId, today]
      ),
      // Van stock summary
      pool.query(
        `SELECT COUNT(DISTINCT sb.product_id)::int AS product_count,
                COALESCE(SUM(sb.qty_available), 0) AS total_qty
         FROM stock_batches sb
         WHERE sb.store_type = 'rep' AND sb.salesperson_id = $1 AND sb.qty_available > 0`,
        [spId]
      ),
      // Pending pre-orders (draft sales references)
      pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM sales_references sr2
         JOIN shops sh ON sh.id = sr2.shop_id
         JOIN sales_routes srt ON srt.id = sh.route_id
         WHERE srt.assigned_salesperson_id = $1 AND sr2.status = 'draft'`,
        [spId]
      ),
    ]);

    const todayInvoices = invoicesTodayRes.rows;
    const col = collectionsRes.rows[0];
    const vs  = vanStockRes.rows[0];

    return res.json({
      success: true,
      hasRoute: true,
      salespersonId: spId,
      repNumber,
      today,
      todayShops: todayShopsRes.rows,
      todayInvoices,
      todaySummary: {
        invoiceCount: todayInvoices.length,
        totalInvoiced: r2(todayInvoices.reduce((s, i) => s + Number(i.total_amount), 0)),
        cashCollected: r2(Number(col.cash_collected)),
        chequeCollected: r2(Number(col.cheque_collected)),
        collectionInvoiceCount: Number(col.invoice_count),
      },
      vanStock: {
        productCount: vs.product_count,
        totalQty: r2(Number(vs.total_qty)),
      },
      pendingPreOrders: preOrdersRes.rows[0]?.cnt ?? 0,
    });
  } catch (err) { next(err); }
}

async function getRepEod(req, res, next) {
  try {
    const { rows: spRows } = await pool.query(
      `SELECT id FROM salespersons WHERE user_id = $1 AND is_active = TRUE LIMIT 1`,
      [req.user.id]
    );
    const spId = spRows[0]?.id ?? null;
    if (!spId) return res.json({ success: true, hasRoute: false });

    const rawDate = req.query.date;
    const dateParam = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : new Date().toISOString().slice(0, 10);

    const [invRes, plannedRes, lostRes, returnsRes, preOrdersRes, receiptsRes] = await Promise.all([
      pool.query(
        `SELECT ci.id, ci.invoice_number, ci.total_amount, ci.amount_paid,
                ci.balance_due, ci.payment_type, ci.status,
                c.name AS customer_name, sh.name AS shop_name, sr.name AS route_name
         FROM customer_invoices ci
         JOIN shops sh ON sh.id = ci.shop_id
         JOIN sales_routes sr ON sr.id = sh.route_id
         JOIN customers c ON c.id = ci.customer_id
         WHERE sr.assigned_salesperson_id = $1 AND ci.invoice_date::date = $2
         ORDER BY ci.id DESC`,
        [spId, dateParam]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS cnt FROM shops sh
         JOIN sales_routes sr ON sr.id = sh.route_id
         WHERE sr.assigned_salesperson_id = $1 AND sh.is_active = TRUE
           AND sh.next_visit_date = $2::date`,
        [spId, dateParam]
      ),
      pool.query(
        `SELECT al.entity_id AS shop_id, sh.name AS shop_name, al.details, al.created_at
         FROM activity_log al
         LEFT JOIN shops sh ON sh.id = al.entity_id
         WHERE al.user_id = $1 AND al.action = 'lost_call'
           AND al.created_at::date = $2`,
        [req.user.id, dateParam]
      ),
      pool.query(
        `SELECT *
         FROM (
           SELECT DISTINCT cr.id, 'RTN-' || cr.id AS return_number, cr.status, c.name AS customer_name, cr.created_at
           FROM customer_returns cr
           JOIN customers c ON c.id = cr.customer_id
           WHERE cr.salesperson_id = $1 AND cr.created_at::date = $2

           UNION ALL

           SELECT r.id, r.return_number, r.status, c.name AS customer_name, r.created_at
           FROM rep_pos_returns r
           JOIN customers c ON c.id = r.customer_id
           WHERE r.salesperson_id = $1 AND r.created_at::date = $2
         ) t
         ORDER BY t.created_at DESC, t.id DESC
         LIMIT 50`,
        [spId, dateParam]
      ),
      pool.query(
        `SELECT sr.id, sr.status,
                'PR-' || to_char(sr.created_at, 'YYYY') || '-' || LPAD(sr.id::text, 5, '0') AS preorder_number,
                sh.name AS shop_name, c.name AS customer_name,
                sr.created_at, sr.visit_date,
                COALESCE(
                  (SELECT SUM(sri.quantity * sri.unit_price)
                   FROM sales_reference_items sri WHERE sri.sales_reference_id = sr.id), 0
                ) AS order_total,
                (SELECT COUNT(*) FROM sales_reference_items sri WHERE sri.sales_reference_id = sr.id) AS item_count
         FROM sales_references sr
         JOIN shops sh ON sh.id = sr.shop_id
         JOIN customers c ON c.id = sh.customer_id
         WHERE sr.salesperson_id = $1 AND sr.created_at::date = $2
         ORDER BY sr.id DESC`,
        [spId, dateParam]
      ),
      pool.query(
        `SELECT rr.id, rr.receipt_number, rr.cash_amount, rr.return_amount, rr.cheque_amount,
                rr.total_applied, rr.change_amount, rr.remaining_advance,
                sh.name AS shop_name, c.name AS customer_name, rr.created_at
         FROM rep_receipts rr
         JOIN shops sh ON sh.id = rr.shop_id
         JOIN customers c ON c.id = rr.customer_id
         WHERE rr.salesperson_id = $1 AND rr.receipt_date = $2
         ORDER BY rr.id DESC`,
        [spId, dateParam]
      ),
    ]);

    const invoices        = invRes.rows;
    const receipts        = receiptsRes.rows;
    const totalInvoiced   = r2(invoices.reduce((s, i) => s + Number(i.total_amount), 0));
    const cashTotal       = r2(
      invoices.filter(i => i.payment_type === 'cash').reduce((s, i) => s + Number(i.amount_paid), 0) +
      receipts.reduce((s, r) => s + Number(r.cash_amount), 0)
    );
    const chequeTotal     = r2(
      invoices.filter(i => i.payment_type === 'cheque').reduce((s, i) => s + Number(i.amount_paid), 0) +
      receipts.reduce((s, r) => s + Number(r.cheque_amount), 0)
    );
    const receiptTotal    = r2(receipts.reduce((s, r) => s + Number(r.total_applied), 0));
    const totalCollected  = r2(invoices.reduce((s, i) => s + Number(i.amount_paid), 0) + receiptTotal);
    const creditTotal     = r2(invoices.filter(i => i.payment_type === 'credit').reduce((s, i) => s + Number(i.total_amount), 0));

    return res.json({
      success: true,
      date: dateParam,
      summary: {
        plannedVisits:  plannedRes.rows[0]?.cnt ?? 0,
        invoiceCount:   invoices.length,
        receiptCount:   receipts.length,
        totalInvoiced,
        totalCollected,
        cashTotal,
        chequeTotal,
        receiptTotal,
        creditTotal,
        lostCallCount:  lostRes.rows.length,
        returnCount:    returnsRes.rows.length,
        preOrderCount:  preOrdersRes.rows.length,
      },
      invoices,
      receipts,
      lostCalls:  lostRes.rows,
      returns:    returnsRes.rows,
      preOrders:  preOrdersRes.rows,
    });
  } catch (err) { next(err); }
}

/**
 * Receipts (no new invoice): allocate across payment methods to open invoices oldest-first.
 * All methods (cash, return from advance, cheque) contribute to the pool.
 * Excess pool stays as advance credit.
 */
async function postReceiptsSettlement(req, res, next) {
  const shopId = parseInt(req.params.shopId, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await createReceiptsSettlementTx({
      client,
      user: req.user,
      body: { ...req.body, shopId },
    });
    await client.query('COMMIT');
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function cancelRepInvoice(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const invoiceId = parseInt(req.params.id, 10);
    const reason = String(req.body.reason || '').trim();
    if (!reason) {
      return res.status(400).json({ success: false, message: 'Cancellation reason is required' });
    }

    // Get rep's salesperson id
    const { rows: spRows } = await client.query(
      `SELECT id FROM salespersons WHERE user_id = $1 AND is_active = TRUE`,
      [req.user.id]
    );
    const spId = spRows[0]?.id;
    if (!spId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, message: 'No salesperson profile' });
    }

    // Load invoice with route ownership check — FOR UPDATE to prevent race
    const { rows: invRows } = await client.query(
      `SELECT ci.*, sh.name AS shop_name, sr.assigned_salesperson_id
       FROM customer_invoices ci
       JOIN shops sh ON sh.id = ci.shop_id
       JOIN sales_routes sr ON sr.id = sh.route_id
       WHERE ci.id = $1 FOR UPDATE`,
      [invoiceId]
    );
    if (!invRows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Invoice not found' });
    }
    const inv = invRows[0];

    if (Number(inv.assigned_salesperson_id) !== Number(spId)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, message: 'You can only cancel your own invoices' });
    }
    if (inv.status === 'cancelled') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Invoice is already cancelled' });
    }
    const ageHours = (Date.now() - new Date(inv.created_at).getTime()) / 3600000;
    if (ageHours > 24) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Invoices can only be cancelled within 24 hours of creation' });
    }

    // Reverse stock — add qty back to rep van as a new batch
    const { rows: lines } = await client.query(
      `SELECT product_id, qty, unit_cost_at_sale FROM invoice_line_items WHERE invoice_id = $1`,
      [invoiceId]
    );
    for (const ln of lines) {
      await client.query(
        `INSERT INTO stock_batches (product_id, batch_no, store_type, salesperson_id, qty_available, cost_price)
         VALUES ($1, $2, 'rep', $3, $4, $5)`,
        [ln.product_id, `INV-CANCEL-${invoiceId}`, spId, ln.qty, ln.unit_cost_at_sale]
      );
    }

    // Reverse payment — if any cash was collected, return it as advance credit
    const amountPaid = r2(Number(inv.amount_paid) || 0);
    if (amountPaid > 0) {
      await client.query(
        `UPDATE customers SET advance_balance = COALESCE(advance_balance, 0) + $1, updated_at = NOW() WHERE id = $2`,
        [amountPaid, inv.customer_id]
      );
    }

    // Cancel the invoice
    await client.query(
      `UPDATE customer_invoices SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
      [invoiceId]
    );

    // Log with reason
    await client.query(
      `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
       VALUES ($1, 'invoice_cancelled', 'invoice', $2, $3)`,
      [req.user.id, invoiceId, JSON.stringify({
        reason,
        invoice_number: inv.invoice_number,
        shop_name: inv.shop_name,
        total_amount: inv.total_amount,
        amount_paid: amountPaid,
      })]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'Invoice cancelled' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function getAdminRepReport(req, res, next) {
  try {
    const spId = parseInt(req.query.salespersonId, 10);
    if (!spId || !Number.isFinite(spId)) {
      // Return list of all reps when no salesperson selected
      const { rows } = await pool.query(
        `SELECT sp.id, sp.kind, u.full_name, u.username,
                (SELECT COUNT(*)::int FROM customer_invoices ci
                 JOIN shops sh ON sh.id = ci.shop_id
                 JOIN sales_routes sr ON sr.id = sh.route_id
                 WHERE sr.assigned_salesperson_id = sp.id
                   AND ci.invoice_date::date = CURRENT_DATE) AS today_invoices,
                (SELECT COALESCE(SUM(ci.total_amount),0) FROM customer_invoices ci
                 JOIN shops sh ON sh.id = ci.shop_id
                 JOIN sales_routes sr ON sr.id = sh.route_id
                 WHERE sr.assigned_salesperson_id = sp.id
                   AND ci.invoice_date::date = CURRENT_DATE) AS today_total,
                (SELECT COUNT(*)::int FROM stock_batches sb
                 WHERE sb.salesperson_id = sp.id AND sb.store_type = 'rep' AND sb.qty_available > 0) AS van_batches
         FROM salespersons sp
         JOIN users u ON u.id = sp.user_id
         WHERE sp.is_active = TRUE
         ORDER BY u.full_name ASC`
      );
      return res.json({ success: true, reps: rows });
    }

    const { rows: spRows } = await pool.query(
      `SELECT sp.id, u.full_name, u.username, sp.kind
       FROM salespersons sp JOIN users u ON u.id = sp.user_id
       WHERE sp.id = $1`,
      [spId]
    );
    if (!spRows.length) return res.status(404).json({ success: false, message: 'Salesperson not found' });
    const rep = spRows[0];

    const rawDate = req.query.date;
    const dateParam = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : new Date().toISOString().slice(0, 10);

    const repUserId = (await pool.query(`SELECT user_id FROM salespersons WHERE id = $1`, [spId])).rows[0]?.user_id;

    const [invRes, plannedRes, lostRes, returnsRes, receiptsRes, preOrdersRes, vanStockRes] = await Promise.all([
      pool.query(
        `SELECT ci.id, ci.invoice_number, ci.total_amount, ci.amount_paid,
                ci.balance_due, ci.payment_type, ci.status,
                c.name AS customer_name, sh.name AS shop_name, sr.name AS route_name
         FROM customer_invoices ci
         JOIN shops sh ON sh.id = ci.shop_id
         JOIN sales_routes sr ON sr.id = sh.route_id
         JOIN customers c ON c.id = ci.customer_id
         WHERE sr.assigned_salesperson_id = $1 AND ci.invoice_date::date = $2
         ORDER BY ci.id DESC`,
        [spId, dateParam]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS cnt FROM shops sh
         JOIN sales_routes sr ON sr.id = sh.route_id
         WHERE sr.assigned_salesperson_id = $1 AND sh.is_active = TRUE
           AND sh.next_visit_date = $2::date`,
        [spId, dateParam]
      ),
      repUserId ? pool.query(
        `SELECT al.entity_id AS shop_id, sh.name AS shop_name, al.details, al.created_at
         FROM activity_log al
         LEFT JOIN shops sh ON sh.id = al.entity_id
         WHERE al.user_id = $1 AND al.action = 'lost_call' AND al.created_at::date = $2`,
        [repUserId, dateParam]
      ) : Promise.resolve({ rows: [] }),
      pool.query(
        `SELECT * FROM (
           SELECT cr.id, 'RTN-' || cr.id AS return_number, cr.status, c.name AS customer_name, cr.created_at,
                  (SELECT COALESCE(SUM(crl.qty * ili.unit_price), 0)
                     FROM customer_return_lines crl
                     JOIN invoice_line_fifo_allocations ilfa ON ilfa.id = crl.invoice_line_fifo_allocation_id
                     JOIN invoice_line_items ili ON ili.id = ilfa.invoice_line_item_id
                    WHERE crl.return_id = cr.id)::numeric AS value,
                  COALESCE((SELECT SUM(adjustment_amount) FROM rep_record_adjustments
                             WHERE entity_type = 'return' AND entity_id = cr.id), 0)::numeric AS adjustment_total
           FROM customer_returns cr JOIN customers c ON c.id = cr.customer_id
           WHERE cr.salesperson_id = $1 AND cr.created_at::date = $2
           UNION ALL
           SELECT r.id, r.return_number, r.status, c.name AS customer_name, r.created_at,
                  r.total_amount::numeric AS value,
                  COALESCE((SELECT SUM(adjustment_amount) FROM rep_record_adjustments
                             WHERE entity_type = 'return' AND entity_id = r.id), 0)::numeric AS adjustment_total
           FROM rep_pos_returns r JOIN customers c ON c.id = r.customer_id
           WHERE r.salesperson_id = $1 AND r.created_at::date = $2
         ) t ORDER BY t.created_at DESC LIMIT 50`,
        [spId, dateParam]
      ),
      pool.query(
        `SELECT rr.id, rr.receipt_number, rr.cash_amount, rr.cheque_amount, rr.return_amount,
                rr.total_applied, rr.change_amount, rr.created_at,
                sh.name AS shop_name, c.name AS customer_name,
                COALESCE((SELECT SUM(adjustment_amount) FROM rep_record_adjustments
                           WHERE entity_type = 'receipt' AND entity_id = rr.id), 0)::numeric AS adjustment_total
           FROM rep_receipts rr
           JOIN shops sh ON sh.id = rr.shop_id
           JOIN customers c ON c.id = rr.customer_id
          WHERE rr.salesperson_id = $1 AND rr.receipt_date = $2
          ORDER BY rr.id DESC`,
        [spId, dateParam]
      ),
      pool.query(
        `SELECT sr.id, sr.status,
                'PR-' || to_char(sr.created_at, 'YYYY') || '-' || LPAD(sr.id::text, 5, '0') AS preorder_number,
                sh.name AS shop_name, c.name AS customer_name,
                sr.created_at, sr.visit_date,
                COALESCE((SELECT SUM(sri.quantity * sri.unit_price) FROM sales_reference_items sri WHERE sri.sales_reference_id = sr.id), 0) AS order_total,
                (SELECT COUNT(*) FROM sales_reference_items sri WHERE sri.sales_reference_id = sr.id) AS item_count
         FROM sales_references sr
         JOIN shops sh ON sh.id = sr.shop_id JOIN customers c ON c.id = sh.customer_id
         WHERE sr.salesperson_id = $1 AND sr.created_at::date = $2
         ORDER BY sr.id DESC`,
        [spId, dateParam]
      ),
      pool.query(
        `SELECT p.name AS product_name, p.sku,
                SUM(sb.qty_available) AS qty_available, p.unit
         FROM stock_batches sb JOIN products p ON p.id = sb.product_id
         WHERE sb.salesperson_id = $1 AND sb.store_type = 'rep' AND sb.qty_available > 0
         GROUP BY p.id, p.name, p.sku, p.unit
         ORDER BY p.name ASC`,
        [spId]
      ),
    ]);

    const invoices       = invRes.rows;
    const totalInvoiced  = r2(invoices.reduce((s, i) => s + Number(i.total_amount), 0));
    const cashTotal      = r2(invoices.filter(i => i.payment_type === 'cash').reduce((s, i) => s + Number(i.amount_paid), 0));
    const chequeTotal    = r2(invoices.filter(i => i.payment_type === 'cheque').reduce((s, i) => s + Number(i.amount_paid), 0));
    const totalCollected = r2(invoices.reduce((s, i) => s + Number(i.amount_paid), 0));
    const creditTotal    = r2(invoices.filter(i => i.payment_type === 'credit').reduce((s, i) => s + Number(i.total_amount), 0));
    const receipts       = receiptsRes.rows;
    const receiptTotal   = r2(receipts.reduce((s, r) => s + Number(r.total_applied), 0));
    const returnsTotal   = r2(returnsRes.rows.reduce((s, r) => s + Number(r.value), 0));

    return res.json({
      success: true,
      rep,
      date: dateParam,
      summary: {
        plannedVisits:  plannedRes.rows[0]?.cnt ?? 0,
        invoiceCount:   invoices.length,
        totalInvoiced,
        totalCollected,
        cashTotal,
        chequeTotal,
        creditTotal,
        lostCallCount:  lostRes.rows.length,
        returnCount:    returnsRes.rows.length,
        returnsTotal,
        receiptCount:   receipts.length,
        receiptTotal,
        preOrderCount:  preOrdersRes.rows.length,
        vanStockCount:  vanStockRes.rows.length,
      },
      invoices,
      lostCalls:  lostRes.rows,
      returns:    returnsRes.rows,
      receipts,
      preOrders:  preOrdersRes.rows,
      vanStock:   vanStockRes.rows,
    });
  } catch (err) { next(err); }
}

async function getInvoiceCancellations(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT al.id, al.created_at, al.details,
              u.full_name AS cancelled_by, u.username
       FROM activity_log al
       JOIN users u ON u.id = al.user_id
       WHERE al.action = 'invoice_cancelled'
       ORDER BY al.created_at DESC
       LIMIT 200`
    );
    return res.json({ success: true, cancellations: rows });
  } catch (err) { next(err); }
}

async function getRepPriceList(req, res, next) {
  try {
    const type = String(req.query.type || 'mrp').toLowerCase();

    const { rows: products } = await pool.query(
      `SELECT p.id, p.name, p.sku, p.case_size,
              COALESCE(p.retail_price, 0) AS mrp
       FROM products p
       WHERE p.is_active = TRUE AND p.is_finished_good = TRUE
       ORDER BY p.sku ASC`
    );

    if (type === 'mrp') {
      return res.json({
        success: true,
        type: 'mrp',
        products: products.map((p) => ({
          id: p.id,
          sku: p.sku,
          name: p.name,
          case_size: p.case_size,
          mrp: Number(p.mrp),
        })),
      });
    }

    const { rows: categories } = await pool.query(
      `SELECT id, name, default_discount_percent
       FROM customer_categories
       WHERE is_active = TRUE
       ORDER BY name ASC`
    );

    const categoryId = req.query.categoryId
      ? parseInt(req.query.categoryId, 10)
      : (categories[0]?.id ?? null);

    let billingByProduct = {};
    if (categoryId) {
      const { rows: prices } = await pool.query(
        `SELECT product_id, billing_price
         FROM product_category_prices
         WHERE category_id = $1`,
        [categoryId]
      );
      billingByProduct = prices.reduce((acc, row) => {
        acc[row.product_id] = Number(row.billing_price);
        return acc;
      }, {});
    }

    return res.json({
      success: true,
      type: 'category',
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        default_discount_percent: Number(c.default_discount_percent ?? 0),
      })),
      categoryId,
      products: products.map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        case_size: p.case_size,
        mrp: Number(p.mrp),
        billing_price: categoryId ? (billingByProduct[p.id] ?? 0) : 0,
      })),
    });
  } catch (err) {
    next(err);
  }
}

async function getRepReceipt(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const spId = await getSalespersonIdByUserId(req.user.id, pool);
    if (!spId) return res.status(403).json({ success: false, message: 'No salesperson profile' });

    const { rows } = await pool.query(
      `SELECT rr.id, rr.receipt_number, rr.receipt_date,
              rr.cash_amount, rr.return_amount, rr.cheque_amount,
              rr.total_applied, rr.change_amount, rr.remaining_advance,
              rr.backdate_status, rr.backdate_requested_date, rr.backdate_rejection_reason,
              sh.name AS shop_name, sh.address AS shop_address,
              sr.name AS route_name
         FROM rep_receipts rr
         JOIN shops sh ON sh.id = rr.shop_id
         LEFT JOIN sales_routes sr ON sr.id = sh.route_id
        WHERE rr.id = $1 AND rr.salesperson_id = $2 AND rr.cancelled_at IS NULL`,
      [id, spId]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Receipt not found' });

    const { rows: settlements } = await pool.query(
      `SELECT ci.invoice_number, s.amount
         FROM invoice_settlements s
         JOIN customer_invoices ci ON ci.id = s.invoice_id
        WHERE s.receipt_id = $1
        ORDER BY s.id ASC`,
      [id]
    );

    const { rows: cheques } = await pool.query(
      `SELECT cheque_number, bank FROM post_dated_cheques WHERE receipt_id = $1 LIMIT 1`,
      [id]
    );

    return res.json({ success: true, receipt: rows[0], settlements, cheque: cheques[0] || null });
  } catch (err) { next(err); }
}

module.exports = {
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
  getInvoiceCancellations,
  getRepReceipt,
};
