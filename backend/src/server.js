const path = require('path');

// .env files live at the project root (one level above /backend).
// Load the base .env first, then the environment-specific override
// (e.g. .env.development) so it can take precedence when present.
require('dotenv').config({
  path: path.resolve(__dirname, '../../', '.env'),
});
require('dotenv').config({
  path: path.resolve(__dirname, '../../', `.env.${process.env.NODE_ENV || 'development'}`),
  override: true,
});

process.on('uncaughtException', (err) => {
  console.error('[uncaughtException] Fatal — exiting so Docker can restart:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection] Fatal — exiting so Docker can restart:', reason);
  process.exit(1);
});

const app = require('./app');
const pool = require('./config/db');
const { startStockAlertScheduler } = require('./services/stockAlerts.service');

const PORT = process.env.PORT || process.env.API_PORT || 5000;

app.listen(PORT, () => {
  startStockAlertScheduler();

  // Heartbeat: memory + pool health every 60 seconds
  setInterval(() => {
    const mem = process.memoryUsage();
    const mb = (b) => Math.round(b / 1024 / 1024);
    console.log(
      `[HEARTBEAT] uptime=${Math.floor(process.uptime())}s | ` +
      `rss=${mb(mem.rss)}MB heap=${mb(mem.heapUsed)}/${mb(mem.heapTotal)}MB | ` +
      `pool total=${pool.totalCount} idle=${pool.idleCount} waiting=${pool.waitingCount}`
    );
  }, 60 * 1000).unref();
  console.log(`
  ╔══════════════════════════════════════════╗
  ║   Niolla Distributed Engine (NDE) API    ║
  ║   Environment : ${(process.env.NODE_ENV || 'development').padEnd(24)}║
  ║   Port        : ${String(PORT).padEnd(24)}║
  ╚══════════════════════════════════════════╝
  `);
});
