/**
 * Next receipt serial RCP-{year}-{NNNNN} (per-year counter).
 * @param {import('pg').PoolClient} client — must be inside an open transaction
 */
async function nextReceiptNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO receipt_number_sequences (year, last_number) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_number = receipt_number_sequences.last_number + 1
     RETURNING last_number`,
    [year]
  );
  const n = rows[0].last_number;
  return `RCP-${year}-${String(n).padStart(5, '0')}`;
}

module.exports = { nextReceiptNumber };
