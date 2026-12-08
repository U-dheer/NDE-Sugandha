function normalizeCreditLimitForDb(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Shared create-shop transaction used by HTTP and sync push.
 * @param {object} params
 * @param {import('pg').PoolClient} params.client
 * @param {object} params.body
 */
async function createRepShopTx({ client, body }) {
  const {
    name,
    ownerName,
    phone,
    whatsappNumber,
    email,
    categoryId,
    creditLimit,
    maxDiscountPercent,
    routeId,
    nextVisitDate,
    address,
    latitude,
    longitude,
    locationLink,
  } = body;

  if (!name || !String(name).trim()) {
    const e = new Error('Shop name is required');
    e.statusCode = 400;
    throw e;
  }
  const cid = Number(categoryId);
  const rid = Number(routeId);
  if (!Number.isFinite(cid) || cid < 1 || !Number.isFinite(rid) || rid < 1) {
    const e = new Error('Invalid category or route');
    e.statusCode = 422;
    throw e;
  }

  const creditForInsert = normalizeCreditLimitForDb(creditLimit);
  const maxDisc = (maxDiscountPercent !== undefined && maxDiscountPercent !== null && maxDiscountPercent !== '')
    ? parseFloat(maxDiscountPercent) : null;

  const { rows: custRows } = await client.query(
    `INSERT INTO customers (name, phone, email, category_id, credit_limit)
     VALUES ($1, $2, $3, $4, COALESCE($5::numeric, 0))
     RETURNING id`,
    [ownerName || name, phone || null, email || null, cid, creditForInsert]
  );
  const customerId = custRows[0].id;

  const lat = (latitude !== undefined && latitude !== null && latitude !== '') ? parseFloat(latitude) : null;
  const lng = (longitude !== undefined && longitude !== null && longitude !== '') ? parseFloat(longitude) : null;

  const locLink = locationLink || null;

  const { rows } = await client.query(
    `INSERT INTO shops (name, owner_name, phone, whatsapp_number, email, customer_id, route_id, next_visit_date, address, max_discount_percent, latitude, longitude, location_link)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11, $12, $13)
     RETURNING id, name, owner_name, phone, whatsapp_number, email, customer_id, route_id, next_visit_date, address, latitude, longitude, location_link, is_active, created_at, max_discount_percent`,
    [name.trim(), ownerName || null, phone || null, whatsappNumber || null, email || null, customerId, rid, nextVisitDate || null, address || null, maxDisc, lat, lng, locLink]
  );

  return rows[0];
}

module.exports = {
  createRepShopTx,
};
