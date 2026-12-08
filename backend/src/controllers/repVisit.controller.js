const pool = require('../config/db');
const { getSalespersonIdByUserId } = require('../services/invoiceGeneration.service');

function numOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Normalise numeric coordinate/duration columns to JS numbers.
function normalize(row) {
  if (!row) return row;
  return {
    ...row,
    check_in_lat: row.check_in_lat != null ? Number(row.check_in_lat) : null,
    check_in_lng: row.check_in_lng != null ? Number(row.check_in_lng) : null,
    check_in_accuracy: row.check_in_accuracy != null ? Number(row.check_in_accuracy) : null,
    check_out_lat: row.check_out_lat != null ? Number(row.check_out_lat) : null,
    check_out_lng: row.check_out_lng != null ? Number(row.check_out_lng) : null,
    check_out_accuracy: row.check_out_accuracy != null ? Number(row.check_out_accuracy) : null,
    duration_minutes: row.duration_minutes != null ? Number(row.duration_minutes) : null,
    geofence_radius_m: row.geofence_radius_m != null ? Number(row.geofence_radius_m) : null,
  };
}

async function getSpId(req) {
  const spId = await getSalespersonIdByUserId(req.user.id);
  return spId;
}

// POST /api/rep/shops/:shopId/check-in
async function checkIn(req, res, next) {
  try {
    const shopId = parseInt(req.params.shopId, 10);
    const spId = await getSpId(req);
    if (!spId) return res.status(403).json({ success: false, message: 'Not a registered salesperson' });

    // Reuse an already-open visit for this rep + shop instead of stacking new ones.
    const open = await pool.query(
      `SELECT * FROM shop_visits
        WHERE shop_id = $1 AND salesperson_id = $2 AND check_out_at IS NULL
        ORDER BY check_in_at DESC LIMIT 1`,
      [shopId, spId]
    );
    if (open.rows[0]) {
      return res.json({ success: true, alreadyOpen: true, visit: normalize(open.rows[0]) });
    }

    const within = req.body.withinGeofence;
    const radius = numOrNull(req.body.geofenceRadius) || null;
    const arrivedAt = within ? new Date() : null;
    const { rows } = await pool.query(
      `INSERT INTO shop_visits
         (shop_id, salesperson_id, check_in_at, check_in_lat, check_in_lng, check_in_accuracy,
          within_geofence, arrived_at, geofence_radius_m)
       VALUES ($1, $2, NOW(), $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [shopId, spId, numOrNull(req.body.lat), numOrNull(req.body.lng), numOrNull(req.body.accuracy),
        within, arrivedAt, radius]
    );
    return res.status(201).json({ success: true, visit: normalize(rows[0]) });
  } catch (err) {
    next(err);
  }
}

// POST /api/rep/shops/:shopId/check-out
async function checkOut(req, res, next) {
  try {
    const shopId = parseInt(req.params.shopId, 10);
    const spId = await getSpId(req);
    if (!spId) return res.status(403).json({ success: false, message: 'Not a registered salesperson' });

    const { rows } = await pool.query(
      `UPDATE shop_visits
         SET check_out_at        = NOW(),
             check_out_lat       = $3,
             check_out_lng       = $4,
             check_out_accuracy  = $5,
             duration_minutes    = EXTRACT(EPOCH FROM (NOW() - check_in_at)) / 60,
             updated_at          = NOW()
       WHERE id = (
         SELECT id FROM shop_visits
         WHERE shop_id = $1 AND salesperson_id = $2 AND check_out_at IS NULL
         ORDER BY check_in_at DESC LIMIT 1
       )
       RETURNING *`,
      [shopId, spId, numOrNull(req.body.lat), numOrNull(req.body.lng), numOrNull(req.body.accuracy)]
    );
    if (!rows[0]) {
      return res.status(404).json({ success: false, message: 'No open visit to check out from' });
    }
    return res.json({ success: true, visit: normalize(rows[0]) });
  } catch (err) {
    next(err);
  }
}

// GET /api/rep/visits  (rep's own; ?shopId=&from=&to=)
async function listVisits(req, res, next) {
  try {
    const spId = await getSpId(req);
    if (!spId) return res.status(403).json({ success: false, message: 'Not a registered salesperson' });

    const params = [spId];
    let sql = `
      SELECT v.*, s.name AS shop_name, s.latitude AS shop_lat, s.longitude AS shop_lng
        FROM shop_visits v
        JOIN shops s ON s.id = v.shop_id
       WHERE v.salesperson_id = $1`;

    if (req.query.shopId) {
      params.push(parseInt(req.query.shopId, 10));
      sql += ` AND v.shop_id = $${params.length}`;
    }
    if (req.query.from) {
      params.push(req.query.from);
      sql += ` AND v.check_in_at::date >= $${params.length}`;
    }
    if (req.query.to) {
      params.push(req.query.to);
      sql += ` AND v.check_in_at::date <= $${params.length}`;
    }
    sql += ` ORDER BY v.check_in_at DESC LIMIT 300`;

    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, visits: rows.map(normalize) });
  } catch (err) {
    next(err);
  }
}

// GET /api/shops/:id/visit-log  (accountability view for owners/admins)
async function listShopVisitLog(req, res, next) {
  try {
    const shopId = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT v.*,
              s.name              AS shop_name,
              s.latitude          AS shop_lat,
              s.longitude         AS shop_lng,
              u.full_name         AS rep_name,
              u.username          AS rep_username
         FROM shop_visits v
         JOIN shops s        ON s.id = v.shop_id
         JOIN salespersons sp ON sp.id = v.salesperson_id
         JOIN users u        ON u.id = sp.user_id
        WHERE v.shop_id = $1
        ORDER BY v.check_in_at DESC
        LIMIT 500`,
      [shopId]
    );
    return res.json({ success: true, visits: rows.map(normalize) });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/visits — owners/admins view any rep's geo-tagged visits
async function listAdminVisits(req, res, next) {
  try {
    const params = [];
    let sql = `
      SELECT v.*,
             s.name              AS shop_name,
             s.latitude          AS shop_lat,
             s.longitude         AS shop_lng,
             u.full_name         AS rep_name,
             u.username          AS rep_username
        FROM shop_visits v
        JOIN shops s        ON s.id = v.shop_id
        JOIN salespersons sp ON sp.id = v.salesperson_id
        JOIN users u        ON u.id = sp.user_id
       WHERE 1=1`;

    if (req.query.salespersonId) {
      params.push(parseInt(req.query.salespersonId, 10));
      sql += ` AND v.salesperson_id = $${params.length}`;
    }
    if (req.query.shopId) {
      params.push(parseInt(req.query.shopId, 10));
      sql += ` AND v.shop_id = $${params.length}`;
    }
    if (req.query.from) {
      params.push(req.query.from);
      sql += ` AND v.check_in_at::date >= $${params.length}`;
    }
    if (req.query.to) {
      params.push(req.query.to);
      sql += ` AND v.check_in_at::date <= $${params.length}`;
    }
    sql += ` ORDER BY v.check_in_at DESC LIMIT 500`;

    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, visits: rows.map(normalize) });
  } catch (err) {
    next(err);
  }
}

module.exports = { checkIn, checkOut, listVisits, listShopVisitLog, listAdminVisits };
