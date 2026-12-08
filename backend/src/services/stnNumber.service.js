/**
 * Next STN transfer number: STN-0000001 (7-digit global sequence).
 * @param {import('pg').PoolClient} client — must be inside an open transaction
 */
async function nextStnNumber(client) {
  const { rows } = await client.query(`SELECT nextval('stn_number_seq') AS n`);
  const n = Number(rows[0]?.n ?? 0);
  if (!Number.isFinite(n) || n < 1) {
    const e = new Error('Failed to generate STN number');
    e.statusCode = 500;
    throw e;
  }
  if (n > 9_999_999) {
    const e = new Error('STN number limit exceeded');
    e.statusCode = 500;
    throw e;
  }
  return `STN-${String(n).padStart(7, '0')}`;
}

module.exports = { nextStnNumber };
