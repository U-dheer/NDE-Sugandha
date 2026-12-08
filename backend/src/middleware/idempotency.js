/**
 * Idempotency middleware for online mutating endpoints.
 *
 * The client sends an `Idempotency-Key` header (a UUID stable across retries of
 * the SAME logical action). On the first request we "claim" the key, run the
 * handler, and persist the response. Any later request with the same key + user
 * replays the stored response instead of executing the handler again — so a
 * retry after a timeout / 421 / 429 / 503 can never create a duplicate record.
 *
 * Must run AFTER `authenticate` (needs req.user.id).
 *
 * Only successful / deterministic client responses (status < 500, not 429) are
 * cached. Transient failures (5xx, 429) release the claim so a retry can run.
 */

const pool = require('../config/db');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function idempotency(req, res, next) {
  const key = req.get('Idempotency-Key');
  const userId = req.user?.id;

  // No key (older clients) or no user → behave exactly as before.
  if (!key || !UUID_RE.test(key) || !userId) return next();

  claimAndMaybeReplay(req, res, next, key, userId).catch((err) => {
    // Never let an idempotency-store hiccup block the actual request.
    console.error('[idempotency] store error:', err.message);
    next();
  });
}

async function claimAndMaybeReplay(req, res, next, key, userId) {
  // Atomically claim the key. If the row already exists, nothing is returned.
  const { rows: claimed } = await pool.query(
    `INSERT INTO idempotency_keys (key, user_id, method, path, status)
     VALUES ($1, $2, $3, $4, 'processing')
     ON CONFLICT (key, user_id) DO NOTHING
     RETURNING key`,
    [key, userId, req.method, req.originalUrl]
  );

  if (claimed.length === 0) {
    // Key already exists — either completed (replay) or still processing.
    const { rows } = await pool.query(
      `SELECT status, response_status, response_body
       FROM idempotency_keys
       WHERE key = $1 AND user_id = $2`,
      [key, userId]
    );
    const existing = rows[0];

    if (existing && existing.status === 'completed') {
      return res
        .status(existing.response_status || 200)
        .json(existing.response_body ?? { success: true });
    }

    // Still processing on another in-flight request — tell the client to back off.
    return res.status(409).json({
      success: false,
      code: 'IDEMPOTENT_IN_PROGRESS',
      message: 'This request is already being processed. Please wait.',
    });
  }

  // We own the claim — capture the response, then persist or release it.
  // Only SUCCESSFUL (2xx) responses are cached for replay. Any error response
  // (validation 400/422, business-rule 409, rate-limit 429, 5xx) releases the
  // claim so the rep can fix the issue and retry — otherwise a one-off error
  // like "insufficient van stock" would be replayed for the whole session.
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    const status = res.statusCode || 200;
    const cacheable = status >= 200 && status < 300;
    const finalize = cacheable
      ? pool.query(
          `UPDATE idempotency_keys
           SET status = 'completed', response_status = $3, response_body = $4
           WHERE key = $1 AND user_id = $2`,
          [key, userId, status, JSON.stringify(body)]
        )
      : pool.query(
          `DELETE FROM idempotency_keys WHERE key = $1 AND user_id = $2`,
          [key, userId]
        );

    finalize
      .catch((err) => console.error('[idempotency] persist error:', err.message))
      .finally(() => originalJson(body));
    return res;
  };

  return next();
}

module.exports = idempotency;
