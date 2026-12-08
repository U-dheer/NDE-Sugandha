const { Pool } = require('pg');

async function waitForDb() {
  const pool = new Pool({
    host: process.env.DB_HOST || 'postgres',
    port: parseInt(process.env.DB_PORT || '5432'),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 2000,
  });

  for (let i = 0; i < 30; i++) {
    try {
      const client = await pool.connect();
      client.release();
      await pool.end();
      console.log('[wait-for-db] Database is ready.');
      return;
    } catch {
      console.log(`[wait-for-db] Waiting for database... (${i + 1}/30)`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('[wait-for-db] Database not available after 60 seconds.');
}

waitForDb().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
