/**
 * Development database reset — wipes all data and re-applies migrations + seed.
 * Run: npm run reset-db  (from backend/)
 *
 * WARNING: Destructive. Removes all transactional and master data.
 */

const path = require('path');
const { execSync } = require('child_process');
const ROOT = path.resolve(__dirname, '../../../');
// Load base .env first, then env-specific override so it takes precedence.
require('dotenv').config({ path: path.join(ROOT, '.env'), override: false });
require('dotenv').config({
  path: path.join(ROOT, `.env.${process.env.NODE_ENV || 'development'}`),
  override: false,
});
require('dotenv').config({
  path: path.resolve(__dirname, '../../', `.env.${process.env.NODE_ENV || 'development'}`),
  override: false,
});

const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT || '5432', 10),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

async function resetDatabase() {
  const client = await pool.connect();
  try {
    console.log('  Dropping public schema...');
    await client.query('DROP SCHEMA public CASCADE');
    await client.query('CREATE SCHEMA public');
    await client.query('GRANT ALL ON SCHEMA public TO public');
    console.log('  ✓ Database cleared');
  } finally {
    client.release();
    await pool.end();
  }

  const backendDir = path.resolve(__dirname, '../..');
  console.log('\n  Re-running migrations...');
  execSync('node src/scripts/migrate.js', { cwd: backendDir, stdio: 'inherit', env: process.env });
  console.log('\n  Re-running seed...');
  execSync('node src/scripts/seed.js', { cwd: backendDir, stdio: 'inherit', env: process.env });
}

console.log('\n--- NDE: Database Reset (development) ---\n');
resetDatabase()
  .then(() => {
    console.log('\n  Reset complete. Default logins restored (see seed output).\n');
    process.exit(0);
  })
  .catch((err) => {
    console.error('\nReset error:', err.message);
    process.exit(1);
  });
