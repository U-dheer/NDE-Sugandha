/**
 * Database migration runner
 * Run: npm run migrate  (from backend/)
 *
 * Creates a schema_migrations tracking table, then applies any
 * .sql files in src/migrations/ that haven't been run yet — in order.
 */

const path = require('path');
const ROOT = path.resolve(__dirname, '../../../');
// Load base .env first, then env-specific override so it takes precedence.
require('dotenv').config({ path: path.join(ROOT, '.env'), override: false });
require('dotenv').config({
  path: path.join(ROOT, `.env.${process.env.NODE_ENV || 'development'}`),
  override: false,
});
// Fallback: also try backend-local env file
require('dotenv').config({
  path: path.resolve(__dirname, '../../', `.env.${process.env.NODE_ENV || 'development'}`),
  override: false,
});

const fs   = require('fs');
const { Pool } = require('pg');

const pool = new Pool({
  host:     process.env.DB_HOST,
  port:     parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

async function migrate() {
  const client = await pool.connect();

  try {
    // Ensure the migrations tracking table exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id         SERIAL PRIMARY KEY,
        filename   VARCHAR(255) UNIQUE NOT NULL,
        applied_at TIMESTAMPTZ  DEFAULT NOW()
      )
    `);

    // Get already-applied filenames
    const { rows: applied } = await client.query(
      'SELECT filename FROM schema_migrations ORDER BY filename'
    );
    const appliedSet = new Set(applied.map(r => r.filename));

    // Collect and sort migration files
    const migrationsDir = path.join(__dirname, '../migrations');
    const files = fs
      .readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();

    let ran = 0;

    for (const file of files) {
      if (appliedSet.has(file)) {
        console.log(`  skip  ${file}`);
        continue;
      }

      console.log(`  run   ${file} ...`);
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (filename) VALUES ($1)',
          [file]
        );
        await client.query('COMMIT');
        console.log(`  ✓     ${file}`);
        ran++;
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed:\n  ${err.message}`);
      }
    }

    if (ran === 0) {
      console.log('\n  All migrations already applied — nothing to do.');
    } else {
      console.log(`\n  ${ran} migration(s) applied.`);
    }
  } finally {
    client.release();
    await pool.end();
  }
}

console.log('\n--- NDE: Database Migrations ---\n');
migrate()
  .then(() => {
    console.log('\nDone.\n');
    process.exit(0);
  })
  .catch(err => {
    console.error('\nERROR:', err.message);
    process.exit(1);
  });
