const pool = require('../config/db');
const { validateImport, commitImport, IMPORT_TYPES } = require('../services/imports');
const { toCsvRow } = require('../services/imports/importHelpers');

async function validate(req, res, next) {
  try {
    const { importType, rows, mapping } = req.body;
    if (!IMPORT_TYPES.includes(importType)) {
      return res.status(400).json({ success: false, message: 'Invalid importType' });
    }
    if (!Array.isArray(rows)) {
      return res.status(400).json({ success: false, message: 'rows must be an array' });
    }
    if (!mapping || typeof mapping !== 'object') {
      return res.status(400).json({ success: false, message: 'mapping is required' });
    }
    const result = await validateImport({ importType, rows, mapping });
    return res.json({
      success: true,
      errors: result.errors,
      validRowIndices: result.validRowIndices,
      stats: result.stats,
      recommendReview: result.recommendReview,
    });
  } catch (err) {
    next(err);
  }
}

async function commit(req, res, next) {
  try {
    const { importType, rows, mapping, partial, originalFilename } = req.body;
    if (!IMPORT_TYPES.includes(importType)) {
      return res.status(400).json({ success: false, message: 'Invalid importType' });
    }
    if (!Array.isArray(rows)) {
      return res.status(400).json({ success: false, message: 'rows must be an array' });
    }
    if (!mapping || typeof mapping !== 'object') {
      return res.status(400).json({ success: false, message: 'mapping is required' });
    }
    const isPartial = partial === true;

    const result = await commitImport({
      importType,
      rows,
      mapping,
      partial: isPartial,
      userId: req.user.id,
      originalFilename: originalFilename || 'upload.xlsx',
    });

    return res.json({
      success: true,
      importLogId: result.importLogId,
      imported: result.imported,
      skipped: result.skipped,
      errors: result.errors,
      recommendReview: result.recommendReview,
    });
  } catch (err) {
    if (err.message === 'VALIDATION_FAILED' && err.payload) {
      return res.status(err.statusCode || 400).json(err.payload);
    }
    if (err.message === 'COMMIT_FAILED' && err.payload) {
      return res.status(err.statusCode || 409).json(err.payload);
    }
    next(err);
  }
}

async function listLogs(req, res, next) {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const { rows } = await pool.query(
      `SELECT il.id, il.user_id, u.username AS user_username, il.import_type, il.original_filename,
              il.status, il.total_rows, il.imported_rows, il.skipped_rows, il.recommend_review,
              il.started_at, il.completed_at
       FROM import_logs il
       JOIN users u ON u.id = il.user_id
       ORDER BY il.id DESC
       LIMIT $1`,
      [limit]
    );
    return res.json({ success: true, logs: rows });
  } catch (err) {
    next(err);
  }
}

async function getLog(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT il.*, u.username AS user_username
       FROM import_logs il
       JOIN users u ON u.id = il.user_id
       WHERE il.id = $1`,
      [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Import log not found' });
    }
    const { rows: errs } = await pool.query(
      `SELECT id, row_number, field_key, message FROM import_log_row_errors WHERE import_log_id = $1 ORDER BY row_number, id`,
      [id]
    );
    return res.json({ success: true, log: rows[0], rowErrors: errs });
  } catch (err) {
    next(err);
  }
}

async function getErrorsCsv(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: log } = await pool.query(`SELECT id, original_filename FROM import_logs WHERE id = $1`, [id]);
    if (log.length === 0) {
      return res.status(404).json({ success: false, message: 'Import log not found' });
    }
    const { rows } = await pool.query(
      `SELECT row_number, field_key, message FROM import_log_row_errors WHERE import_log_id = $1 ORDER BY row_number, id`,
      [id]
    );
    const header = toCsvRow(['row_number', 'field_key', 'message']);
    const lines = rows.map((r) => toCsvRow([r.row_number, r.field_key || '', r.message]));
    const csv = [header, ...lines].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="import-${id}-errors.csv"`);
    return res.send(csv);
  } catch (err) {
    next(err);
  }
}

async function listTemplates(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, import_type, mapping_json, created_at
       FROM import_mapping_templates
       WHERE user_id = $1
       ORDER BY name ASC`,
      [req.user.id]
    );
    return res.json({ success: true, templates: rows });
  } catch (err) {
    // Table may not exist yet (migration 037 pending) — return empty list gracefully
    if (err.code === '42P01') return res.json({ success: true, templates: [] });
    next(err);
  }
}

async function createTemplate(req, res, next) {
  try {
    const { name, importType, mappingJson } = req.body;
    if (!IMPORT_TYPES.includes(importType)) {
      return res.status(400).json({ success: false, message: 'Invalid importType' });
    }
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'name is required' });
    }
    if (!mappingJson || typeof mappingJson !== 'object') {
      return res.status(400).json({ success: false, message: 'mappingJson is required' });
    }
    const { rows } = await pool.query(
      `INSERT INTO import_mapping_templates (user_id, name, import_type, mapping_json)
       VALUES ($1, $2, $3, $4::jsonb)
       RETURNING id, name, import_type, mapping_json, created_at`,
      [req.user.id, String(name).trim(), importType, JSON.stringify(mappingJson)]
    );
    return res.status(201).json({ success: true, template: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'A template with this name already exists for this import type' });
    }
    // Table not yet created (migration 037 pending)
    if (err.code === '42P01') {
      return res.status(503).json({ success: false, message: 'Template storage not ready yet — please try again after the next deployment.' });
    }
    next(err);
  }
}

async function deleteTemplate(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rowCount } = await pool.query(
      `DELETE FROM import_mapping_templates WHERE id = $1 AND user_id = $2`,
      [id, req.user.id]
    );
    if (rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Template not found' });
    }
    return res.json({ success: true, message: 'Deleted' });
  } catch (err) {
    if (err.code === '42P01') return res.status(404).json({ success: false, message: 'Template not found' });
    next(err);
  }
}

module.exports = {
  validate,
  commit,
  listLogs,
  getLog,
  getErrorsCsv,
  listTemplates,
  createTemplate,
  deleteTemplate,
};
