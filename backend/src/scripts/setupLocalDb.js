/**
 * One-time local DB bootstrap (postgres superuser).
 * Run: node src/scripts/setupLocalDb.js
 */
const { Pool } = require('pg');

const SUPER = {
  host: process.env.PG_SUPER_HOST || 'localhost',
  port: parseInt(process.env.PG_SUPER_PORT || '5432', 10),
  user: process.env.PG_SUPER_USER || 'postgres',
  password: process.env.PG_SUPER_PASSWORD || 'postgres',
  database: 'postgres',
};

const APP_USER = process.env.DB_USER || 'vdrex_user';
const APP_PASS = process.env.DB_PASSWORD || 'vdrex_dev_pass_2026';
const APP_DB = process.env.DB_NAME || 'vdrex_db';

async function main() {
  const pool = new Pool(SUPER);
  const client = await pool.connect();
  try {
    const { rows } = await client.query(
      'SELECT 1 FROM pg_roles WHERE rolname = $1',
      [APP_USER]
    );
    if (rows.length === 0) {
      await client.query(`CREATE USER ${APP_USER} WITH PASSWORD '${APP_PASS.replace(/'/g, "''")}'`);
      console.log(`Created user ${APP_USER}`);
    } else {
      await client.query(`ALTER USER ${APP_USER} WITH PASSWORD '${APP_PASS.replace(/'/g, "''")}'`);
      console.log(`Updated password for ${APP_USER}`);
    }

    const db = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [APP_DB]
    );
    if (db.rowCount === 0) {
      await client.query(`CREATE DATABASE ${APP_DB} OWNER ${APP_USER}`);
      console.log(`Created database ${APP_DB}`);
    } else {
      console.log(`Database ${APP_DB} already exists`);
    }

    await client.query(`GRANT ALL PRIVILEGES ON DATABASE ${APP_DB} TO ${APP_USER}`);
    console.log('Done.');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Setup failed:', err.message);
  process.exit(1);
});
