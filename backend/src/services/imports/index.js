const pool = require('../../config/db');
const { mapRow } = require('./importHelpers');

const handlers = {
  customers: require('./customersImport'),
  products: require('./productsImport'),
  stock_balances: require('./stockBalancesImport'),
  historical_invoices: require('./historicalInvoicesImport'),
  customer_categories: require('./customerCategoriesImport'),
  routes: require('./routesImport'),
  shops: require('./shopsImport'),
  vdrex_legacy: require('./vdrexLegacyImport'),
};

const IMPORT_TYPES = Object.keys(handlers);

function getHandler(importType) {
  const h = handlers[importType];
  if (!h) throw new Error(`Unknown import type: ${importType}`);
  return h;
}

function mapAllRows(rawRows, mapping, importType) {
  const h = handlers[importType];
  // Handlers that do their own internal mapping (e.g. vdrex_legacy)
  if (h && h.mapRow) return rawRows.map((r) => h.mapRow(r, mapping));
  return rawRows.map((r) => mapRow(r, mapping));
}

async function validateImport({ importType, rows, mapping }) {
  const h = getHandler(importType);
  // vdrex_legacy validates raw rows directly (internal mapping)
  if (importType === 'vdrex_legacy') return h.validateRows(rows);
  const mapped = mapAllRows(rows, mapping, importType);
  return h.validateRows(mapped);
}

async function commitImport({
  importType,
  rows,
  mapping,
  partial,
  userId,
  originalFilename,
}) {
  const h = getHandler(importType);
  const isRaw = importType === 'vdrex_legacy';
  const mapped = isRaw ? rows : mapAllRows(rows, mapping, importType);
  const validation = await h.validateRows(isRaw ? rows : mapped);

  if (!partial && validation.errors.length > 0) {
    const err = new Error('VALIDATION_FAILED');
    err.statusCode = 400;
    err.payload = {
      success: false,
      errors: validation.errors,
      recommendReview: validation.recommendReview,
      stats: validation.stats,
    };
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const totalRows = mapped.length;
    let toCommitIndices = validation.validRowIndices;
    if (!partial) {
      toCommitIndices = mapped.map((_, i) => i);
    }

    // Map newer import types to the values the legacy CHECK constraint allows.
    // Migration 037 will widen the constraint; until then this keeps commits working.
    const LOG_TYPE_MAP = {
      vdrex_legacy:        'historical_invoices',
      customer_categories: 'customers',
      routes:              'customers',
      shops:               'customers',
    };
    const logImportType = LOG_TYPE_MAP[importType] || importType;

    const { rows: logInsert } = await client.query(
      `INSERT INTO import_logs (
         user_id, import_type, original_filename, status, total_rows, imported_rows, skipped_rows,
         recommend_review, summary_json, started_at, completed_at
       ) VALUES ($1, $2, $3, 'completed', $4, 0, 0, $5, $6::jsonb, NOW(), NOW())
       RETURNING id`,
      [
        userId,
        logImportType,
        (originalFilename || 'import').slice(0, 500),
        totalRows,
        validation.recommendReview,
        JSON.stringify({ stats: validation.stats }),
      ]
    );
    const importLogId = logInsert[0].id;

    const rowErrorsToStore = [];

    if (partial) {
      for (const e of validation.errors) {
        rowErrorsToStore.push({
          rowNumber: e.rowIndex + 1,
          fieldKey: e.field,
          message: e.message,
        });
      }
    }

    const commitResult = await h.commitRows(isRaw ? rows : mapped, toCommitIndices, userId, client);

    if (!partial && (commitResult.rowErrors || []).length > 0) {
      await client.query('ROLLBACK');
      const err = new Error('COMMIT_FAILED');
      err.statusCode = 409;
      err.payload = {
        success: false,
        message: 'One or more rows failed to import',
        failures: commitResult.rowErrors,
      };
      throw err;
    }

    for (const re of commitResult.rowErrors || []) {
      rowErrorsToStore.push(re);
    }

    const imported = commitResult.imported;
    const skippedTotal = totalRows - imported;

    for (const re of rowErrorsToStore) {
      await client.query(
        `INSERT INTO import_log_row_errors (import_log_id, row_number, field_key, message)
         VALUES ($1, $2, $3, $4)`,
        [importLogId, re.rowNumber, re.fieldKey || null, re.message]
      );
    }

    await client.query(
      `UPDATE import_logs
       SET imported_rows = $2,
           skipped_rows = $3,
           summary_json = $4::jsonb,
           completed_at = NOW()
       WHERE id = $1`,
      [
        importLogId,
        imported,
        skippedTotal,
        JSON.stringify({
          stats: validation.stats,
          commitNotes: commitResult.notes || null,
        }),
      ]
    );

    await client.query('COMMIT');

    return {
      importLogId,
      imported,
      skipped: skippedTotal,
      errors: validation.errors,
      recommendReview: validation.recommendReview,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  IMPORT_TYPES,
  validateImport,
  commitImport,
  mapAllRows,
};
