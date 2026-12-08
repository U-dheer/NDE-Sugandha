const pool = require('../config/db');

const ALL_COLS = `
  id, name, sku, barcode, category, unit, units,
  product_cost, retail_price, wholesale_price, discount,
  stock, low_stock_alert, reorder_level,
  brand_code, supplier_code,
  manufacture_date, expiry_date, slow_movement_flag_date,
  image, is_finished_good, is_active, created_at, updated_at
`;

async function listProducts(req, res, next) {
  try {
    const { search = '', category, isActive, isFinishedGood, sortDir } = req.query;
    const dir = sortDir === 'desc' ? 'DESC' : 'ASC';
    const params = [];
    const where  = [];

    if (search.trim()) {
      params.push(`%${search.trim()}%`);
      where.push(`(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length} OR p.barcode ILIKE $${params.length})`);
    }
    if (category) {
      params.push(category);
      where.push(`p.category = $${params.length}`);
    }
    if (isActive === 'true' || isActive === 'false') {
      params.push(isActive === 'true');
      where.push(`p.is_active = $${params.length}`);
    }
    if (isFinishedGood === 'true' || isFinishedGood === 'false') {
      params.push(isFinishedGood === 'true');
      where.push(`p.is_finished_good = $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT ${ALL_COLS} FROM products p
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY
         CASE WHEN REGEXP_REPLACE(p.sku, '[^0-9]', '', 'g') ~ '^[0-9]+$'
              THEN CAST(REGEXP_REPLACE(p.sku, '[^0-9]', '', 'g') AS BIGINT)
              ELSE 999999999 END ${dir},
         p.sku ${dir}`,
      params
    );
    return res.json({ success: true, products: rows });
  } catch (err) {
    next(err);
  }
}

async function getProduct(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT ${ALL_COLS} FROM products WHERE id = $1`,
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
    return res.json({ success: true, product: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function createProduct(req, res, next) {
  try {
    const {
      name, sku, barcode, category, unit, units,
      productCost, retailPrice, wholesalePrice, discount,
      stock, lowStockAlert, reorderLevel,
      brandCode, supplierCode,
      manufactureDate, expiryDate, slowMovementFlagDate,
      image, isFinishedGood,
    } = req.body;

    const { rows } = await pool.query(
      `INSERT INTO products (
         name, sku, barcode, category, unit, units,
         product_cost, retail_price, wholesale_price, discount,
         stock, low_stock_alert, reorder_level,
         brand_code, supplier_code,
         manufacture_date, expiry_date, slow_movement_flag_date,
         image, is_finished_good
       ) VALUES (
         $1,$2,$3,$4,$5,$6,
         $7,$8,$9,$10,
         $11,$12,$13,
         $14,$15,
         $16,$17,$18,
         $19,$20
       ) RETURNING ${ALL_COLS}`,
      [
        name.trim(), sku.trim().toUpperCase(), barcode || null, category || null,
        unit.trim(), units || null,
        productCost || null, retailPrice || null, wholesalePrice || null, discount || 0,
        stock || 0, lowStockAlert || 0, reorderLevel || lowStockAlert || 0,
        brandCode || null, supplierCode || null,
        manufactureDate || null, expiryDate || null, slowMovementFlagDate || null,
        image || null, isFinishedGood || false,
      ]
    );
    return res.status(201).json({ success: true, message: 'Product created', product: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      const col = err.constraint?.includes('barcode') ? 'Barcode' : 'SKU';
      return res.status(409).json({ success: false, message: `${col} already exists` });
    }
    next(err);
  }
}

async function updateProduct(req, res, next) {
  try {
    const {
      name, sku, barcode, category, unit, units,
      productCost, retailPrice, wholesalePrice, discount,
      stock, lowStockAlert, reorderLevel,
      brandCode, supplierCode,
      manufactureDate, expiryDate, slowMovementFlagDate,
      image, isFinishedGood, isActive,
    } = req.body;

    const { rows } = await pool.query(
      `UPDATE products SET
         name=$2, sku=$3, barcode=$4, category=$5, unit=$6, units=$7,
         product_cost=$8, retail_price=$9, wholesale_price=$10, discount=$11,
         stock=$12, low_stock_alert=$13, reorder_level=$14,
         brand_code=$15, supplier_code=$16,
         manufacture_date=$17, expiry_date=$18, slow_movement_flag_date=$19,
         image=$20, is_finished_good=$21,
         is_active=COALESCE($22, is_active),
         updated_at=NOW()
       WHERE id=$1
       RETURNING ${ALL_COLS}`,
      [
        req.params.id,
        name.trim(), sku.trim().toUpperCase(), barcode || null, category || null,
        unit.trim(), units || null,
        productCost || null, retailPrice || null, wholesalePrice || null, discount ?? 0,
        stock ?? 0, lowStockAlert ?? 0, reorderLevel ?? lowStockAlert ?? 0,
        brandCode || null, supplierCode || null,
        manufactureDate || null, expiryDate || null, slowMovementFlagDate || null,
        image || null, isFinishedGood ?? false, isActive,
      ]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
    return res.json({ success: true, message: 'Product updated', product: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      const col = err.constraint?.includes('barcode') ? 'Barcode' : 'SKU';
      return res.status(409).json({ success: false, message: `${col} already exists` });
    }
    next(err);
  }
}

async function deactivateProduct(req, res, next) {
  try {
    const { rows } = await pool.query(
      `UPDATE products SET is_active=FALSE, updated_at=NOW() WHERE id=$1 RETURNING id, name, is_active`,
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
    return res.json({ success: true, message: 'Product deactivated', product: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function reactivateProduct(req, res, next) {
  try {
    const { rows } = await pool.query(
      `UPDATE products SET is_active=TRUE, updated_at=NOW() WHERE id=$1 RETURNING id, name, is_active`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Product not found' });
    return res.json({ success: true, message: 'Product activated', product: rows[0] });
  } catch (err) { next(err); }
}

async function deleteProduct(req, res, next) {
  try {
    const { rows: linked } = await pool.query(
      `SELECT COUNT(*) FROM purchase_order_items WHERE product_id=$1`,
      [req.params.id]
    );
    if (parseInt(linked[0].count) > 0) {
      return res.status(409).json({ success: false, message: 'Cannot delete — product has linked purchase orders. Deactivate instead.' });
    }
    const { rows } = await pool.query(
      `DELETE FROM products WHERE id=$1 RETURNING id, name`,
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
    return res.json({ success: true, message: 'Product deleted' });
  } catch (err) {
    next(err);
  }
}

async function getProductPrices(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT cc.id AS category_id, cc.name AS category_name,
              COALESCE(pcp.billing_price, 0) AS billing_price
       FROM customer_categories cc
       LEFT JOIN product_category_prices pcp
         ON pcp.product_id = $1 AND pcp.category_id = cc.id
       WHERE cc.is_active = TRUE
       ORDER BY cc.name ASC`,
      [req.params.id]
    );
    return res.json({ success: true, prices: rows });
  } catch (err) {
    next(err);
  }
}

async function updateProductPrices(req, res, next) {
  const client = await pool.connect();
  try {
    const { prices } = req.body;
    if (!Array.isArray(prices)) {
      return res.status(400).json({ success: false, message: 'prices must be an array' });
    }
    await client.query('BEGIN');
    for (const p of prices) {
      await client.query(
        `INSERT INTO product_category_prices (product_id, category_id, billing_price, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (product_id, category_id)
         DO UPDATE SET billing_price = EXCLUDED.billing_price, updated_at = NOW()`,
        [req.params.id, p.categoryId, p.billingPrice ?? 0]
      );
    }
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Billing prices saved' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function getProductFreeIssues(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT cc.id AS category_id, cc.name AS category_name,
              pfi.tier1_qty, pfi.tier1_free, pfi.tier2_qty, pfi.tier2_free
       FROM customer_categories cc
       LEFT JOIN product_free_issues pfi
         ON pfi.product_id = $1 AND pfi.category_id = cc.id
       WHERE cc.is_active = TRUE
       ORDER BY cc.name ASC`,
      [req.params.id]
    );
    return res.json({ success: true, freeIssues: rows });
  } catch (err) {
    next(err);
  }
}

async function updateProductFreeIssues(req, res, next) {
  const client = await pool.connect();
  try {
    const { freeIssues } = req.body;
    if (!Array.isArray(freeIssues)) {
      return res.status(400).json({ success: false, message: 'freeIssues must be an array' });
    }
    await client.query('BEGIN');
    for (const fi of freeIssues) {
      const t1q = fi.tier1Qty !== '' && fi.tier1Qty != null ? Number(fi.tier1Qty) : null;
      const t1f = fi.tier1Free !== '' && fi.tier1Free != null ? Number(fi.tier1Free) : null;
      const t2q = fi.tier2Qty !== '' && fi.tier2Qty != null ? Number(fi.tier2Qty) : null;
      const t2f = fi.tier2Free !== '' && fi.tier2Free != null ? Number(fi.tier2Free) : null;
      if (t1q == null && t1f == null && t2q == null && t2f == null) {
        await client.query(
          `DELETE FROM product_free_issues WHERE product_id = $1 AND category_id = $2`,
          [req.params.id, fi.categoryId]
        );
      } else {
        await client.query(
          `INSERT INTO product_free_issues
             (product_id, category_id, tier1_qty, tier1_free, tier2_qty, tier2_free, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (product_id, category_id)
           DO UPDATE SET tier1_qty=$3, tier1_free=$4, tier2_qty=$5, tier2_free=$6, updated_at=NOW()`,
          [req.params.id, fi.categoryId, t1q, t1f, t2q, t2f]
        );
      }
    }
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Free issues saved' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = { listProducts, getProduct, createProduct, updateProduct, deactivateProduct, reactivateProduct, deleteProduct, getProductPrices, updateProductPrices, getProductFreeIssues, updateProductFreeIssues };
