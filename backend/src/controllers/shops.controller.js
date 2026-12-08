const https = require('https');
const pool = require('../config/db');
const creditService = require('../services/customerCredit.service');
const { getSalespersonByUserId } = require('./salespersons.controller');
const { createRepShopTx } = require('../services/repShopCreate.service');

function extractCoordsFromUrl(url) {
  let m = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (m) return { latitude: parseFloat(m[1]), longitude: parseFloat(m[2]) };
  m = url.match(/[?&]q=(-?\d+\.?\d*),(-?\d+\.?\d*)/);
  if (m) return { latitude: parseFloat(m[1]), longitude: parseFloat(m[2]) };
  m = url.match(/[?&]ll=(-?\d+\.?\d*),(-?\d+\.?\d*)/);
  if (m) return { latitude: parseFloat(m[1]), longitude: parseFloat(m[2]) };
  try {
    m = decodeURIComponent(url).match(/query=(-?\d+\.?\d*)[,\s]+(-?\d+\.?\d*)/);
    if (m) return { latitude: parseFloat(m[1]), longitude: parseFloat(m[2]) };
  } catch {}
  return null;
}

function followRedirect(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      const final = res.headers.location ? res.headers.location : url;
      res.resume();
      resolve(final);
    }).on('error', reject).setTimeout(8000, function () { this.destroy(); reject(new Error('timeout')); });
  });
}

async function parseLocation(req, res, next) {
  try {
    const raw = String(req.body.url || '').trim();
    if (!raw) return res.status(400).json({ success: false, message: 'URL is required' });

    let coords = extractCoordsFromUrl(raw);
    if (coords) return res.json({ success: true, ...coords });

    if (/goo\.gl|maps\.app/i.test(raw)) {
      try {
        const final = await followRedirect(raw);
        coords = extractCoordsFromUrl(final);
        if (coords) return res.json({ success: true, ...coords });
        coords = extractCoordsFromUrl(decodeURIComponent(final));
        if (coords) return res.json({ success: true, ...coords });
      } catch {}
    }

    return res.status(422).json({ success: false, message: 'Could not extract coordinates from this link. Try copying the full Google Maps URL.' });
  } catch (err) {
    next(err);
  }
}

async function listShops(req, res, next) {
  try {
    const { search = '', routeId, is_active, pendingVisit } = req.query;
    const params = [];
    const where = [];

    if (search.trim()) {
      params.push(`%${search.trim()}%`);
      where.push(`(s.name ILIKE $${params.length} OR s.owner_name ILIKE $${params.length} OR s.phone ILIKE $${params.length})`);
    }
    if (routeId) {
      const rid = parseInt(routeId, 10);
      if (Number.isFinite(rid)) {
        params.push(rid);
        where.push(`s.route_id = $${params.length}`);
      }
    }
    if (is_active === 'true' || is_active === 'false') {
      params.push(is_active === 'true');
      where.push(`s.is_active = $${params.length}`);
    }
    if (pendingVisit === 'true') {
      where.push('s.next_visit_date IS NOT NULL AND s.next_visit_date < CURRENT_DATE');
    }

    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      const sp = await getSalespersonByUserId(req.user.id);
      if (!sp) return res.json({ success: true, shops: [] });
      params.push(sp.id);
      where.push(`sr.assigned_salesperson_id = $${params.length}`);
    }

    const finalWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const sql = `
      SELECT s.id, s.shop_number, s.name, s.owner_name, s.phone, s.whatsapp_number, s.email, s.address,
             s.latitude, s.longitude, s.location_link,
             s.customer_id, s.route_id, s.next_visit_date, s.is_active, s.created_at,
             s.max_discount_percent,
             c.credit_limit, c.category_id,
             cc.name AS category_name, cc.default_discount_percent,
             sr.name AS route_name, sr.region AS route_region
      FROM shops s
      JOIN customers c ON c.id = s.customer_id
      JOIN customer_categories cc ON cc.id = c.category_id
      JOIN sales_routes sr ON sr.id = s.route_id
      ${finalWhere}
      ORDER BY s.name ASC
    `;

    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, shops: rows });
  } catch (err) {
    next(err);
  }
}

async function getShop(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT s.id, s.shop_number, s.name, s.owner_name, s.phone, s.whatsapp_number, s.email, s.address,
              s.latitude, s.longitude, s.location_link,
              s.customer_id, s.route_id, s.next_visit_date, s.is_active, s.created_at,
              s.max_discount_percent,
              c.credit_limit, c.category_id,
              cc.name AS category_name, cc.default_discount_percent, cc.credit_limit AS category_credit_limit,
              sr.name AS route_name, sr.region AS route_region
       FROM shops s
       JOIN customers c ON c.id = s.customer_id
       JOIN customer_categories cc ON cc.id = c.category_id
       JOIN sales_routes sr ON sr.id = s.route_id
       WHERE s.id = $1`,
      [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }
    const shop = rows[0];

    const credit = await creditService.getCreditSummary(shop.customer_id);
    const graceDays = await creditService.getGraceDays();

    return res.json({ success: true, shop, credit, graceDays });
  } catch (err) {
    next(err);
  }
}

async function listPendingVisits(req, res, next) {
  try {
    const sql = `
      SELECT s.id, s.shop_number, s.name, s.owner_name, s.phone, s.email, s.customer_id, s.route_id,
             s.next_visit_date, s.address, s.is_active, s.created_at,
             c.credit_limit, c.category_id,
             cc.name AS category_name,
             sr.name AS route_name, sr.region AS route_region
      FROM shops s
      JOIN customers c ON c.id = s.customer_id
      JOIN customer_categories cc ON cc.id = c.category_id
      JOIN sales_routes sr ON sr.id = s.route_id
      WHERE s.is_active = TRUE
        AND s.next_visit_date IS NOT NULL
        AND s.next_visit_date < CURRENT_DATE
      ORDER BY s.next_visit_date ASC NULLS LAST, s.name ASC
    `;
    const { rows } = await pool.query(sql);
    return res.json({ success: true, shops: rows });
  } catch (err) {
    next(err);
  }
}

async function createShop(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const shop = await createRepShopTx({ client, body: req.body });
    await client.query('COMMIT');
    return res.status(201).json({ success: true, shop });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23503') {
      return res.status(422).json({ success: false, message: 'Invalid category or route' });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function updateShop(req, res, next) {
  const client = await pool.connect();
  try {
    const {
      name               = undefined,
      ownerName          = undefined,
      phone              = undefined,
      whatsappNumber     = undefined,
      email              = undefined,
      categoryId         = undefined,
      creditLimit        = undefined,
      maxDiscountPercent = undefined,
      routeId            = undefined,
      nextVisitDate,
      address            = undefined,
      isActive           = undefined,
      latitude           = undefined,
      longitude          = undefined,
      locationLink       = undefined,
    } = req.body;

    // Get current customer_id for this shop
    const { rows: shopRows } = await pool.query('SELECT customer_id FROM shops WHERE id = $1', [req.params.id]);
    if (shopRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }
    const customerId = shopRows[0].customer_id;

    await client.query('BEGIN');

    // Update linked customer if category or credit limit changed
    if (categoryId !== undefined || creditLimit !== undefined || ownerName !== undefined || phone !== undefined || email !== undefined) {
      await client.query(
        `UPDATE customers SET
           name       = COALESCE($2, name),
           phone      = COALESCE($3, phone),
           email      = COALESCE($4, email),
           category_id  = COALESCE($5, category_id),
           credit_limit = COALESCE($6, credit_limit),
           updated_at   = NOW()
         WHERE id = $1`,
        [customerId, ownerName !== undefined ? ownerName || null : null, phone !== undefined ? phone || null : null,
         email !== undefined ? email || null : null, categoryId || null, creditLimit !== undefined ? creditLimit : null]
      );
    }

    const maxDisc = maxDiscountPercent !== undefined
      ? (maxDiscountPercent === null || maxDiscountPercent === '' ? null : parseFloat(maxDiscountPercent))
      : undefined;

    const { rows } = await client.query(
      `UPDATE shops
       SET name                = COALESCE($2, name),
           owner_name          = COALESCE($3, owner_name),
           phone               = COALESCE($4, phone),
           whatsapp_number     = CASE WHEN $16::boolean THEN $17 ELSE whatsapp_number END,
           email               = COALESCE($5, email),
           route_id            = COALESCE($6, route_id),
           next_visit_date     = COALESCE($7::date, next_visit_date),
           address             = COALESCE($8, address),
           is_active           = COALESCE($9, is_active),
           max_discount_percent = CASE WHEN $10::boolean THEN $11::numeric ELSE max_discount_percent END,
           latitude            = CASE WHEN $12::boolean THEN $13::numeric ELSE latitude END,
           longitude           = CASE WHEN $14::boolean THEN $15::numeric ELSE longitude END,
           location_link       = CASE WHEN $18::boolean THEN $19 ELSE location_link END,
           updated_at          = NOW()
       WHERE id = $1
       RETURNING id, name, owner_name, phone, whatsapp_number, email, customer_id, route_id, next_visit_date, address, latitude, longitude, location_link, is_active, max_discount_percent, updated_at`,
      [
        req.params.id,
        name?.trim() || null,
        ownerName !== undefined ? ownerName || null : null,
        phone !== undefined ? phone || null : null,
        email !== undefined ? email || null : null,
        routeId !== undefined ? routeId : null,
        nextVisitDate !== undefined ? nextVisitDate : null,
        address !== undefined ? address : null,
        isActive !== undefined ? isActive : null,
        maxDiscountPercent !== undefined,
        maxDisc,
        latitude !== undefined,
        latitude !== undefined ? latitude : null,
        longitude !== undefined,
        longitude !== undefined ? longitude : null,
        whatsappNumber !== undefined,
        whatsappNumber !== undefined ? whatsappNumber || null : null,
        locationLink !== undefined,
        locationLink !== undefined ? locationLink || null : null,
      ]
    );

    await client.query('COMMIT');
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }
    return res.json({ success: true, shop: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function deleteShop(req, res, next) {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);

    await client.query('BEGIN');
    const { rows: shopRows } = await client.query(
      `SELECT id, customer_id FROM shops WHERE id = $1`,
      [id]
    );
    if (shopRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }

    await client.query(
      `UPDATE shops
       SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1`,
      [id]
    );
    await client.query(
      `UPDATE customers
       SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1`,
      [shopRows[0].customer_id]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'Shop deleted' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function getDashboardSummary(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);

    const { rows: shopRows } = await pool.query(
      `SELECT s.id, s.customer_id FROM shops s WHERE s.id = $1 AND s.is_active = TRUE`,
      [id]
    );
    if (!shopRows.length) {
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }
    const { customer_id } = shopRows[0];

    const [overdueR, lastVisitR, pdcR, billingR] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(balance_due), 0)::numeric AS amount
         FROM customer_invoices
         WHERE customer_id = $1 AND status IN ('open','partial')
           AND balance_due > 0 AND CURRENT_DATE > due_date`,
        [customer_id]
      ),
      pool.query(
        `SELECT MAX(invoice_date) AS last_date
         FROM customer_invoices
         WHERE shop_id = $1 AND status != 'cancelled'`,
        [id]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS count, COALESCE(SUM(face_amount), 0)::numeric AS amount
         FROM post_dated_cheques
         WHERE customer_id = $1 AND status = 'pending'`,
        [customer_id]
      ),
      pool.query(
        `SELECT COALESCE(SUM(total_amount), 0)::numeric AS total,
                to_char(date_trunc('month', CURRENT_DATE), 'Mon YYYY') AS month_label
         FROM customer_invoices
         WHERE shop_id = $1 AND status != 'cancelled'
           AND date_trunc('month', invoice_date) = date_trunc('month', CURRENT_DATE)`,
        [id]
      ),
    ]);

    const lastDate = lastVisitR.rows[0]?.last_date ?? null;
    let daysSinceLastVisit = null;
    if (lastDate) {
      const ms = Date.now() - new Date(lastDate).getTime();
      daysSinceLastVisit = Math.floor(ms / (1000 * 60 * 60 * 24));
    }

    return res.json({
      success: true,
      summary: {
        overdue_count:          overdueR.rows[0].count,
        overdue_amount:         parseFloat(overdueR.rows[0].amount),
        last_visit_date:        lastDate,
        days_since_last_visit:  daysSinceLastVisit,
        pending_cheques_count:  pdcR.rows[0].count,
        pending_cheques_amount: parseFloat(pdcR.rows[0].amount),
        billing_month_label:    billingR.rows[0].month_label,
        billing_month_total:    parseFloat(billingR.rows[0].total),
      },
    });
  } catch (err) {
    next(err);
  }
}

async function recordLostCall(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { notes } = req.body;

    const { rows } = await pool.query(`SELECT id FROM shops WHERE id = $1 AND is_active = TRUE`, [id]);
    if (!rows.length) return res.status(404).json({ success: false, message: 'Shop not found' });

    await pool.query(
      `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
       VALUES ($1, 'lost_call', 'shop', $2, $3)`,
      [req.user.id, id, notes ? JSON.stringify({ notes }) : null]
    );

    return res.json({ success: true, message: 'Lost call recorded' });
  } catch (err) {
    next(err);
  }
}

async function listShopMessages(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT sm.id, sm.message, sm.is_active, sm.created_at, u.username AS created_by_name
       FROM shop_messages sm
       LEFT JOIN users u ON u.id = sm.created_by
       WHERE sm.shop_id = $1 AND sm.is_active = TRUE
       ORDER BY sm.created_at DESC`,
      [id]
    );
    return res.json({ success: true, messages: rows });
  } catch (err) {
    next(err);
  }
}

async function createShopMessage(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { message } = req.body;
    if (!message || !String(message).trim()) {
      return res.status(400).json({ success: false, message: 'Message text is required' });
    }
    const { rows: shopRows } = await pool.query(`SELECT id FROM shops WHERE id = $1 AND is_active = TRUE`, [id]);
    if (!shopRows.length) return res.status(404).json({ success: false, message: 'Shop not found' });

    const { rows } = await pool.query(
      `INSERT INTO shop_messages (shop_id, message, created_by) VALUES ($1, $2, $3) RETURNING id, message, created_at`,
      [id, String(message).trim(), req.user.id]
    );
    return res.status(201).json({ success: true, message: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function deleteShopMessage(req, res, next) {
  try {
    const msgId = parseInt(req.params.msgId, 10);
    await pool.query(`UPDATE shop_messages SET is_active = FALSE WHERE id = $1`, [msgId]);
    return res.json({ success: true, message: 'Message removed' });
  } catch (err) {
    next(err);
  }
}

module.exports = { listShops, listPendingVisits, getShop, createShop, updateShop, deleteShop, getDashboardSummary, recordLostCall, listShopMessages, createShopMessage, deleteShopMessage, parseLocation };
