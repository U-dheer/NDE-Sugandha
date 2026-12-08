/**
 * Day 8 — Sales reference draft + submit → invoice, pricing, credit, marketing FIFO.
 */

const pool = require('../config/db');
const { deductStockFIFO } = require('./stockFifo.service');
const {
  getAvailableCredit,
  getActiveCreditOverride,
} = require('./customerCredit.service');

const MARKETING = 'marketing';
const REP_STORE = 'rep';
const REP_PRE_STORE = 'rep_pre';

/**
 * Resolve which rep stock pool an invoice should bill from.
 * A per-invoice override ('van' | 'pre') wins; otherwise fall back to the
 * salesperson's default (salespersons.billing_store), which itself defaults to 'van'.
 * @returns {Promise<'rep'|'rep_pre'>} the stock_batches.store_type to deduct from.
 */
async function resolveBillingRepStore(client, salespersonId, override) {
  let choice = override === 'van' || override === 'pre' ? override : null;
  if (!choice) {
    const { rows } = await client.query(
      `SELECT COALESCE(billing_store, 'van') AS billing_store FROM salespersons WHERE id = $1`,
      [salespersonId]
    );
    choice = rows[0]?.billing_store === 'pre' ? 'pre' : 'van';
  }
  return choice === 'pre' ? REP_PRE_STORE : REP_STORE;
}

async function getSetting(key, client = pool) {
  const { rows } = await client.query(`SELECT value FROM system_settings WHERE key = $1`, [key]);
  return rows[0]?.value ?? null;
}

async function getSalespersonIdByUserId(userId, client = pool) {
  const { rows } = await client.query(
    `SELECT id FROM salespersons WHERE user_id = $1 AND is_active = TRUE`,
    [userId]
  );
  return rows[0]?.id ?? null;
}

async function nextInvoiceNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO invoice_number_sequences (year, last_number) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_number = invoice_number_sequences.last_number + 1
     RETURNING last_number`,
    [year]
  );
  const n = rows[0].last_number;
  return `INV-${year}-${String(n).padStart(5, '0')}`;
}

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function loadShopForAccess(client, shopId) {
  const { rows } = await client.query(
    `SELECT s.id, s.customer_id, s.route_id, sr.assigned_salesperson_id
     FROM shops s
     LEFT JOIN sales_routes sr ON sr.id = s.route_id
     WHERE s.id = $1 AND s.is_active = TRUE`,
    [shopId]
  );
  return rows[0] || null;
}

async function assertShopAccess({ client, shopId, salespersonId, role }) {
  const shop = await loadShopForAccess(client, shopId);
  if (!shop) {
    const err = new Error('Shop not found');
    err.statusCode = 404;
    throw err;
  }
  if (role === 'admin' || role === 'super_admin' || role === 'accountant') {
    return shop;
  }
  if (Number(shop.assigned_salesperson_id) !== Number(salespersonId)) {
    const err = new Error('Shop is not on your route');
    err.statusCode = 403;
    throw err;
  }
  return shop;
}

function resolveSalespersonId({ role, bodySalespersonId, userSalespersonId }) {
  if (role === 'admin' || role === 'super_admin' || role === 'accountant') {
    if (bodySalespersonId != null) return Number(bodySalespersonId);
    return userSalespersonId;
  }
  return userSalespersonId;
}

async function computePricingLines({
  items,
  categoryDiscountPercent,
  vatRatePercent,
  repFreeDiscountEnabled,
  paymentType,
  billingPriceMap = new Map(),
  client,
}) {
  const lines = [];
  for (const item of items) {
    const pid = item.productId;
    const qty = Number(item.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      const err = new Error('Each line needs quantity > 0');
      err.statusCode = 400;
      throw err;
    }
    const { rows: pr } = await client.query(
      `SELECT id, name, default_selling_price FROM products WHERE id = $1 AND is_active = TRUE`,
      [pid]
    );
    if (!pr.length) {
      const err = new Error(`Product ${pid} not found or inactive`);
      err.statusCode = 400;
      throw err;
    }

    let unitPrice;
    let catDisc;
    if (item.isFreeIssue) {
      unitPrice = 0;
      catDisc = 0;
    } else if (billingPriceMap.has(pid)) {
      // Billing price is the pre-negotiated category price — category discount not applied on top
      unitPrice = billingPriceMap.get(pid);
      catDisc = 0;
    } else {
      unitPrice = item.unitPrice != null ? Number(item.unitPrice) : Number(pr[0].default_selling_price);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        const err = new Error(`Invalid unit price for product ${pid}`);
        err.statusCode = 400;
        throw err;
      }
      catDisc = Number(categoryDiscountPercent) || 0;
    }

    let extraDisc = item.isFreeIssue ? 0 : (item.extraDiscountPercent != null ? Number(item.extraDiscountPercent) : 0);
    if (!Number.isFinite(extraDisc) || extraDisc < 0 || extraDisc > 100) {
      const err = new Error('Invalid extra discount percent');
      err.statusCode = 400;
      throw err;
    }
    if (extraDisc > 0 && !repFreeDiscountEnabled) {
      extraDisc = 0;
    }
    const gross = qty * unitPrice;
    const afterCat = gross * (1 - catDisc / 100);
    const lineTotal = afterCat * (1 - extraDisc / 100);
    lines.push({
      productId: pid,
      productName: pr[0].name,
      qty,
      unitPrice,
      categoryDiscountPercent: catDisc,
      lineDiscountPercent: extraDisc,
      lineTotal: round2(lineTotal),
      isFreeIssue: item.isFreeIssue || false,
    });
  }
  const subtotal = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
  const vatAmount = round2((subtotal * (Number(vatRatePercent) || 0)) / 100);
  const totalAmount = round2(subtotal + vatAmount);
  return { lines, subtotal, vatAmount, totalAmount };
}

async function replaceDraftItems(client, salesReferenceId, items) {
  await client.query(`DELETE FROM sales_reference_items WHERE sales_reference_id = $1`, [
    salesReferenceId,
  ]);
  for (const it of items) {
    let up = it.unitPrice != null ? Number(it.unitPrice) : null;
    if (up === null || !Number.isFinite(up)) {
      const r = await client.query(`SELECT default_selling_price FROM products WHERE id = $1`, [
        it.productId,
      ]);
      up = Number(r.rows[0]?.default_selling_price ?? 0);
    }
    await client.query(
      `INSERT INTO sales_reference_items (sales_reference_id, product_id, quantity, unit_price, extra_discount_percent, is_free_issue)
       VALUES ($1, $2, $3, $4, COALESCE($5, 0), COALESCE($6, FALSE))`,
      [
        salesReferenceId,
        it.productId,
        it.quantity,
        round2(up),
        it.extraDiscountPercent != null ? it.extraDiscountPercent : 0,
        it.isFreeIssue || false,
      ]
    );
  }
}

/** Insert items with explicit prices (null unit_price uses product default at submit time). */
async function insertDraftItems(client, salesReferenceId, items) {
  for (const it of items) {
    const up =
      it.unitPrice != null
        ? Number(it.unitPrice)
        : (
            await client.query(`SELECT default_selling_price FROM products WHERE id = $1`, [
              it.productId,
            ])
          ).rows[0]?.default_selling_price ?? 0;
    await client.query(
      `INSERT INTO sales_reference_items (sales_reference_id, product_id, quantity, unit_price, extra_discount_percent, is_free_issue)
       VALUES ($1, $2, $3, $4, COALESCE($5, 0), COALESCE($6, FALSE))`,
      [
        salesReferenceId,
        it.productId,
        it.quantity,
        round2(Number(up)),
        it.extraDiscountPercent != null ? it.extraDiscountPercent : 0,
        it.isFreeIssue || false,
      ]
    );
  }
}

async function createDraftSalesReference({
  client,
  userId,
  role,
  shopId,
  visitDate,
  nextVisitDate,
  notes,
  items,
  salespersonId: bodySalespersonId,
  status: initialStatus = 'draft',
}) {
  const userSp = await getSalespersonIdByUserId(userId, client);
  const salespersonId = resolveSalespersonId({
    role,
    bodySalespersonId,
    userSalespersonId: userSp,
  });
  if (!salespersonId) {
    const err = new Error('No salesperson profile for this user; admins must pass salespersonId');
    err.statusCode = 400;
    throw err;
  }
  await assertShopAccess({ client, shopId, salespersonId, role });

  const { rows } = await client.query(
    `INSERT INTO sales_references (shop_id, salesperson_id, visit_date, next_visit_date, status, notes, created_by)
     VALUES ($1, $2, $3::date, $4::date, $5, $6, $7)
     RETURNING id, shop_id, salesperson_id, visit_date, next_visit_date, status, notes, created_at`,
    [shopId, salespersonId, visitDate, nextVisitDate, initialStatus, notes || null, userId]
  );
  const ref = rows[0];
  if (items?.length) {
    await insertDraftItems(client, ref.id, items);
  }
  return ref;
}

async function updateDraftSalesReference({
  client,
  userId,
  role,
  salesReferenceId,
  shopId,
  visitDate,
  nextVisitDate,
  notes,
  items,
  salespersonId: newSalespersonId,
}) {
  const { rows: refRows } = await client.query(
    `SELECT * FROM sales_references WHERE id = $1 FOR UPDATE`,
    [salesReferenceId]
  );
  if (!refRows.length) {
    const err = new Error('Sales reference not found');
    err.statusCode = 404;
    throw err;
  }
  const ref = refRows[0];
  if (ref.status !== 'draft') {
    const err = new Error('Only draft sales references can be updated');
    err.statusCode = 400;
    throw err;
  }
  const userSp = await getSalespersonIdByUserId(userId, client);
  if (role !== 'admin' && role !== 'super_admin' && role !== 'accountant' && Number(ref.salesperson_id) !== Number(userSp)) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }

  // Admin can reassign salesperson; others keep the original
  const spId = (role === 'admin' || role === 'super_admin' || role === 'accountant') && newSalespersonId != null
    ? Number(newSalespersonId)
    : ref.salesperson_id;
  const sid = shopId != null ? shopId : ref.shop_id;
  await assertShopAccess({ client, shopId: sid, salespersonId: spId, role });

  const sets = [];
  const vals = [];
  let p = 1;
  if (shopId != null) {
    sets.push(`shop_id = $${p++}`);
    vals.push(shopId);
  }
  if (visitDate != null) {
    sets.push(`visit_date = $${p++}::date`);
    vals.push(visitDate);
  }
  if (nextVisitDate != null) {
    sets.push(`next_visit_date = $${p++}::date`);
    vals.push(nextVisitDate);
  }
  if (notes !== undefined) {
    sets.push(`notes = $${p++}`);
    vals.push(notes);
  }
  if ((role === 'admin' || role === 'super_admin' || role === 'accountant') && newSalespersonId != null) {
    sets.push(`salesperson_id = $${p++}`);
    vals.push(spId);
  }
  if (sets.length) {
    vals.push(salesReferenceId);
    await client.query(
      `UPDATE sales_references SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${p}`,
      vals
    );
  }

  if (items) {
    await replaceDraftItems(client, salesReferenceId, items);
  }

  const { rows: out } = await client.query(`SELECT * FROM sales_references WHERE id = $1`, [
    salesReferenceId,
  ]);
  return out[0];
}

async function getRepQtyAvailableForSubmit(client, salespersonId, productId, storeType = REP_STORE) {
  const { rows: repAvailRows } = await client.query(
    `SELECT COALESCE(SUM(qty_available), 0) AS total
     FROM stock_batches
     WHERE product_id = $1 AND store_type = $2 AND salesperson_id = $3 AND qty_available > 0`,
    [productId, storeType, salespersonId]
  );
  return parseFloat(repAvailRows[0].total);
}

async function resolveOpenReferenceInvoiceLines({ client, salespersonId, itemRows, lineOverrides, storeType = REP_STORE }) {
  const ovMap = new Map();
  if (Array.isArray(lineOverrides)) {
    for (const o of lineOverrides) {
      if (o == null || o.productId == null) continue;
      ovMap.set(Number(o.productId), Number(o.quantity));
    }
  }
  const out = [];
  for (const r of itemRows) {
    const orig = parseFloat(r.quantity);
    if (!Number.isFinite(orig) || orig <= 0) continue;
    const repAvail = await getRepQtyAvailableForSubmit(client, salespersonId, r.product_id, storeType);
    let q;
    if (ovMap.has(r.product_id)) {
      q = Math.min(orig, Math.max(0, ovMap.get(r.product_id)));
      if (!Number.isFinite(q)) q = 0;
    } else {
      q = Math.min(orig, repAvail);
    }
    if (q > repAvail + 1e-6) {
      const err = new Error(
        `Insufficient rep stock for "${r.product_name}": invoicing ${q}, available ${repAvail}`
      );
      err.statusCode = 400;
      throw err;
    }
    if (q > 0) {
      out.push({ ...r, quantity: round2(q) });
    }
  }
  return out;
}

async function computeSalesReferenceCreditReserveTotal(client, salesReferenceId) {
  const { rows: refRows } = await client.query(`SELECT sr.* FROM sales_references sr WHERE sr.id = $1`, [
    salesReferenceId,
  ]);
  if (!refRows.length) {
    const err = new Error('Sales reference not found');
    err.statusCode = 404;
    throw err;
  }
  const ref = refRows[0];
  const shop = await loadShopForAccess(client, ref.shop_id);
  if (!shop) {
    const err = new Error('Shop not found');
    err.statusCode = 404;
    throw err;
  }
  const { rows: itemRows } = await client.query(
    `SELECT sri.*, p.name AS product_name FROM sales_reference_items sri
     JOIN products p ON p.id = sri.product_id AND p.is_active = TRUE
     WHERE sri.sales_reference_id = $1`,
    [salesReferenceId]
  );
  if (!itemRows.length) {
    const err = new Error('Add at least one line item');
    err.statusCode = 400;
    throw err;
  }

  const vatStr = await getSetting('vat_rate_percent', client);
  const repDiscStr = await getSetting('rep_free_discount_enabled', client);
  const vatRatePercent = parseFloat(vatStr ?? '0') || 0;
  const repFreeDiscountEnabled = String(repDiscStr ?? 'false').toLowerCase() === 'true';

  const { rows: catRow } = await client.query(
    `SELECT cc.id AS category_id, cc.default_discount_percent
     FROM customers c
     JOIN customer_categories cc ON cc.id = c.category_id
     WHERE c.id = $1`,
    [shop.customer_id]
  );
  const categoryId = catRow[0]?.category_id ?? null;
  const categoryDiscountPercent = parseFloat(catRow[0]?.default_discount_percent ?? 0);

  const billingPriceMap = new Map();
  if (categoryId) {
    const productIds = itemRows.map((r) => r.product_id);
    const { rows: bpRows } = await client.query(
      `SELECT product_id, billing_price FROM product_category_prices
       WHERE category_id = $1 AND product_id = ANY($2) AND billing_price > 0`,
      [categoryId, productIds]
    );
    for (const r of bpRows) {
      billingPriceMap.set(r.product_id, parseFloat(r.billing_price));
    }
  }

  const items = itemRows.map((r) => ({
    productId: r.product_id,
    quantity: r.quantity,
    unitPrice: r.unit_price,
    extraDiscountPercent: r.extra_discount_percent,
  }));

  const { totalAmount } = await computePricingLines({
    items,
    categoryDiscountPercent,
    vatRatePercent,
    repFreeDiscountEnabled,
    paymentType: 'credit',
    billingPriceMap,
    client,
  });
  return { totalAmount: round2(totalAmount) };
}

async function confirmPreSalesOrderTx({ client, userId, role, salesReferenceId, deliveryDate }) {
  const { rows: refRows } = await client.query(`SELECT * FROM sales_references WHERE id = $1 FOR UPDATE`, [
    salesReferenceId,
  ]);
  if (!refRows.length) {
    const err = new Error('Sales reference not found');
    err.statusCode = 404;
    throw err;
  }
  const ref = refRows[0];
  if (ref.status !== 'draft') {
    const err = new Error('Only draft pre-sales orders can be confirmed');
    err.statusCode = 400;
    throw err;
  }

  const userSp = await getSalespersonIdByUserId(userId, client);
  if (role !== 'admin' && role !== 'super_admin' && role !== 'accountant' && Number(ref.salesperson_id) !== Number(userSp)) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }

  await assertShopAccess({
    client,
    shopId: ref.shop_id,
    salespersonId: ref.salesperson_id,
    role,
  });

  const d = (deliveryDate || '').trim();
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const err = new Error('deliveryDate is required (YYYY-MM-DD)');
    err.statusCode = 400;
    throw err;
  }

  // Load items before updating status
  const { rows: items } = await client.query(
    `SELECT product_id, quantity FROM sales_reference_items WHERE sales_reference_id = $1`,
    [salesReferenceId]
  );
  if (!items.length) {
    const err = new Error('Pre-order has no items');
    err.statusCode = 400;
    throw err;
  }

  await client.query(
    `UPDATE sales_references
     SET status = 'open',
         delivery_date = $2::date,
         confirmed_at = NOW(),
         credit_reserved_amount = 0,
         updated_at = NOW()
     WHERE id = $1`,
    [salesReferenceId, d]
  );

  return { status: 'open' };
}

async function submitSalesReferenceTx({
  client,
  userId,
  role,
  salesReferenceId,
  paymentType,
  amountPaid: partialAmountPaid,
  dueDate,
  lineOverrides,
  customMessage,
  customBillNumber,
  isPreOrder = false,
  billingStore, // 'van' | 'pre' per-invoice override; defaults to the rep's billing_store
  repFieldSale = false, // true only for an atomic direct field sale (draft+submit in one transaction) — not a pre-existing unconfirmed pre-order being submitted directly
}) {
  const { rows: refRows } = await client.query(
    `SELECT sr.* FROM sales_references sr WHERE sr.id = $1 FOR UPDATE`,
    [salesReferenceId]
  );
  if (!refRows.length) {
    const err = new Error('Sales reference not found');
    err.statusCode = 404;
    throw err;
  }
  const ref = refRows[0];
  if (ref.status === 'submitted') {
    const err = new Error('Sales reference already submitted');
    err.statusCode = 400;
    throw err;
  }
  if (ref.status === 'cancelled') {
    const err = new Error('Cannot submit a cancelled sales reference');
    err.statusCode = 400;
    throw err;
  }
  if (ref.status === 'draft' && (role === 'sales_rep' || role === 'agent') && !repFieldSale) {
    const err = new Error(
      'Confirm this pre-sales order on the preview screen first. The office will create the invoice after that.'
    );
    err.statusCode = 400;
    throw err;
  }
  if (ref.status === 'open' && role !== 'admin' && role !== 'super_admin' && role !== 'accountant') {
    const err = new Error('Only office staff can invoice a confirmed pre-sales order');
    err.statusCode = 403;
    throw err;
  }

  const userSp = await getSalespersonIdByUserId(userId, client);
  const canBillAnyRep = role === 'admin' || role === 'super_admin' || role === 'accountant' || role === 'agent';
  if (!canBillAnyRep && Number(ref.salesperson_id) !== Number(userSp)) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }

  const shop = await assertShopAccess({
    client,
    shopId: ref.shop_id,
    salespersonId: ref.salesperson_id,
    role: canBillAnyRep ? 'admin' : role,
  });

  const { rows: itemRows } = await client.query(
    `SELECT sri.*, p.name AS product_name FROM sales_reference_items sri
     JOIN products p ON p.id = sri.product_id AND p.is_active = TRUE
     WHERE sri.sales_reference_id = $1`,
    [salesReferenceId]
  );
  if (!itemRows.length) {
    const err = new Error('Add at least one line item before submit');
    err.statusCode = 400;
    throw err;
  }

  const workingRows = itemRows;

  const vatStr = await getSetting('vat_rate_percent', client);
  const repDiscStr = await getSetting('rep_free_discount_enabled', client);
  const vatRatePercent = parseFloat(vatStr ?? '0') || 0;
  const repFreeDiscountEnabled = String(repDiscStr ?? 'false').toLowerCase() === 'true';

  const { rows: catRow } = await client.query(
    `SELECT cc.id AS category_id, cc.default_discount_percent
     FROM customers c
     JOIN customer_categories cc ON cc.id = c.category_id
     WHERE c.id = $1`,
    [shop.customer_id]
  );
  const categoryId = catRow[0]?.category_id ?? null;
  const categoryDiscountPercent = parseFloat(catRow[0]?.default_discount_percent ?? 0);

  const items = workingRows.map((r) => ({
    productId: r.product_id,
    quantity: r.quantity,
    unitPrice: r.unit_price,
    extraDiscountPercent: r.extra_discount_percent,
    isFreeIssue: r.is_free_issue || false,
  }));

  // Load billing prices for this customer category; products with billing_price > 0 override
  // the default_selling_price + category_discount approach with a fixed negotiated price.
  const billingPriceMap = new Map();
  if (categoryId) {
    const productIds = workingRows.filter((r) => !r.is_free_issue).map((r) => r.product_id);
    const { rows: bpRows } = await client.query(
      `SELECT product_id, billing_price FROM product_category_prices
       WHERE category_id = $1 AND product_id = ANY($2) AND billing_price > 0`,
      [categoryId, productIds]
    );
    for (const r of bpRows) {
      billingPriceMap.set(r.product_id, parseFloat(r.billing_price));
    }
  }

  if (!['cash', 'credit', 'partial'].includes(paymentType)) {
    const err = new Error('paymentType must be cash, credit, or partial');
    err.statusCode = 400;
    throw err;
  }

  const { lines, subtotal, vatAmount, totalAmount } = await computePricingLines({
    items,
    categoryDiscountPercent,
    vatRatePercent,
    repFreeDiscountEnabled,
    paymentType,
    billingPriceMap,
    client,
  });

  let amountPaid = 0;
  let balanceDue = 0;
  let status = 'open';
  if (paymentType === 'cash') {
    amountPaid = totalAmount;
    balanceDue = 0;
    status = 'paid';
  } else if (paymentType === 'credit') {
    amountPaid = 0;
    balanceDue = totalAmount;
    status = 'open';
  } else {
    // Partial / cheque: any amount > 0. Only min(payment, total) applies to this invoice;
    // the rest stays as customer balance (underpay) or advance credit (overpay).
    const rawPaid = round2(Number(partialAmountPaid));
    if (!Number.isFinite(rawPaid) || rawPaid <= 0) {
      const err = new Error('Payment amount must be greater than 0');
      err.statusCode = 400;
      throw err;
    }
    const appliedToInvoice = round2(Math.min(rawPaid, totalAmount));
    amountPaid = appliedToInvoice;
    balanceDue = round2(totalAmount - appliedToInvoice);
    if (balanceDue <= 0) {
      balanceDue = 0;
      status = 'paid';
    } else {
      status = 'partial';
    }
    const overpay = round2(rawPaid - totalAmount);
    if (overpay > 0) {
      await client.query(
        `UPDATE customers SET advance_balance = COALESCE(advance_balance, 0) + $1 WHERE id = $2`,
        [overpay, shop.customer_id]
      );
    }
  }

  const creditNeeded = balanceDue;
  if (creditNeeded > 0) {
    if (!dueDate) {
      const err = new Error('dueDate is required when there is a balance on account');
      err.statusCode = 400;
      throw err;
    }
    const override = await getActiveCreditOverride(shop.customer_id, new Date(), client);
    const available = await getAvailableCredit(shop.customer_id, client);
    const reservedBoost =
      ref.status === 'open' ? Math.max(0, parseFloat(ref.credit_reserved_amount) || 0) : 0;
    const effectiveAvailable =
      available != null && reservedBoost > 0 ? available + reservedBoost : available;
    if (!override && (effectiveAvailable === null || effectiveAvailable < creditNeeded)) {
      const err = new Error('Insufficient credit for this sale');
      err.statusCode = 400;
      err.details = {
        available_credit: available,
        effective_available_with_preorder_release: effectiveAvailable,
        required: creditNeeded,
      };
      throw err;
    }
  }

  // Which rep pool this invoice bills from: 'rep' (van) or 'rep_pre' (pre-sales).
  // Per-invoice override wins; else the rep's saved default. Van reps are unaffected.
  const billingRepStore = await resolveBillingRepStore(client, ref.salesperson_id, billingStore);

  const lineCosts = [];
  for (const ln of lines) {
    if (isPreOrder) {
      // Pre-order invoices: stock is not loaded on the van at invoice time — skip stock deduction.
      // Cost is recorded as 0; stock movement handled separately when stock is loaded.
      lineCosts.push({ ...ln, unitCostAtSale: 0, fifoDeductions: [] });
    } else {
      // Check rep store availability BEFORE deducting to prevent partial double-deduction:
      // if we started a rep deduction and it ran out mid-batch, then fell back to marketing
      // for the full qty, both deductions would commit in the same transaction.
      let fifo;
      const { rows: repAvailRows } = await client.query(
        `SELECT COALESCE(SUM(qty_available), 0) AS total
         FROM stock_batches
         WHERE product_id = $1 AND store_type = $2 AND salesperson_id = $3 AND qty_available > 0`,
        [ln.productId, billingRepStore, ref.salesperson_id]
      );
      const repAvailable = parseFloat(repAvailRows[0].total);

      if (repAvailable >= ln.qty) {
        fifo = await deductStockFIFO({
          productId: ln.productId,
          qtyNeeded: ln.qty,
          storeType: billingRepStore,
          salespersonId: ref.salesperson_id,
          client,
        });
      } else {
        fifo = await deductStockFIFO({
          productId: ln.productId,
          qtyNeeded: ln.qty,
          storeType: MARKETING,
          client,
        });
      }
      let totalCost = 0;
      for (const d of fifo.deductions) {
        totalCost += d.deductedQty * d.costPrice;
      }
      const unitCostAtSale = ln.qty > 0 ? round2(totalCost / ln.qty) : 0;
      lineCosts.push({ ...ln, unitCostAtSale, fifoDeductions: fifo.deductions });
    }
  }

  const invoiceNumber = await nextInvoiceNumber(client);
  const invoiceDate = ref.visit_date;
  const due = dueDate || invoiceDate;

  const inv = await client.query(
    `INSERT INTO customer_invoices (
        customer_id, invoice_number, balance_due, due_date, status,
        sales_reference_id, shop_id, payment_type, invoice_date,
        subtotal, vat_amount, total_amount, amount_paid, vat_rate,
        created_by_user_id, custom_message, custom_bill_number
      ) VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9::date,$10,$11,$12,$13,$14,$15,$16,$17)
      RETURNING id`,
    [
      shop.customer_id,
      invoiceNumber,
      balanceDue,
      due,
      status,
      salesReferenceId,
      ref.shop_id,
      paymentType,
      invoiceDate,
      subtotal,
      vatAmount,
      totalAmount,
      amountPaid,
      vatRatePercent,
      userId,
      customMessage || null,
      customBillNumber || null,
    ]
  );
  const invoiceId = inv.rows[0].id;

  for (const ln of lineCosts) {
    const { rows: lineRows } = await client.query(
      `INSERT INTO invoice_line_items (
        invoice_id, product_id, qty, unit_price, category_discount_percent,
        line_discount_percent, line_total, unit_cost_at_sale, is_free_issue
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      RETURNING id`,
      [
        invoiceId,
        ln.productId,
        ln.qty,
        ln.unitPrice,
        ln.categoryDiscountPercent,
        ln.lineDiscountPercent,
        ln.lineTotal,
        ln.unitCostAtSale,
        ln.isFreeIssue || false,
      ]
    );
    const invoiceLineItemId = lineRows[0].id;
    for (const d of ln.fifoDeductions || []) {
      const { rows: br } = await client.query(
        `SELECT batch_no, expiry_date FROM stock_batches WHERE id = $1`,
        [d.batchId]
      );
      const batchNo = br[0]?.batch_no ?? '';
      const expiryDate = br[0]?.expiry_date ?? null;
      await client.query(
        `INSERT INTO invoice_line_fifo_allocations (
          invoice_line_item_id, stock_batch_id, qty, unit_cost, batch_no, expiry_date
        ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [invoiceLineItemId, d.batchId, d.deductedQty, d.costPrice, batchNo, expiryDate]
      );
    }
  }

  await client.query(
    `UPDATE sales_references
     SET status = 'completed', credit_reserved_amount = 0, updated_at = NOW()
     WHERE id = $1`,
    [salesReferenceId]
  );

  await client.query(
    `UPDATE shops SET next_visit_date = $2::date, updated_at = NOW() WHERE id = $1`,
    [ref.shop_id, ref.next_visit_date]
  );

  return { invoiceId, invoiceNumber, totalAmount, balanceDue, status };
}

module.exports = {
  getSetting,
  getSalespersonIdByUserId,
  nextInvoiceNumber,
  assertShopAccess,
  loadShopForAccess,
  createDraftSalesReference,
  updateDraftSalesReference,
  confirmPreSalesOrderTx,
  submitSalesReferenceTx,
  computeSalesReferenceCreditReserveTotal,
  getRepQtyAvailableForSubmit,
  round2,
};
