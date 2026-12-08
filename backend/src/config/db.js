const { Pool } = require('pg');

const REQUIRED_DB_ENV = ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const missing = REQUIRED_DB_ENV.filter((k) => process.env[k] == null || process.env[k] === '');
if (missing.length) {
  throw new Error(
    `Missing required database environment variables: ${missing.join(', ')}. ` +
      `Check that .env (and/or .env.${process.env.NODE_ENV || 'development'}) is present at the project root.`
  );
}

const pool = new Pool({
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  max: 20,
  idleTimeoutMillis: 60000,
  connectionTimeoutMillis: 10000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
});

function poolStats() {
  return `total=${pool.totalCount} idle=${pool.idleCount} waiting=${pool.waitingCount}`;
}

pool.on('connect', () => {
  console.log(`[DB] New connection opened — ${poolStats()}`);
});

pool.on('remove', () => {
  console.log(`[DB] Connection closed — ${poolStats()}`);
});

pool.on('error', (err) => {
  console.error(`[DB] Pool error — ${poolStats()} — ${err.message}`);
});

// Log pool stats every 5 minutes so we can see pressure building in logs
setInterval(() => {
  console.log(`[DB:POOL] ${poolStats()}`);
}, 5 * 60 * 1000).unref();

module.exports = pool;
