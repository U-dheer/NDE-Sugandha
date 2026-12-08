const express = require('express');
const pool = require('../config/db');

const router = express.Router();

/** Process liveness — always 200 when the API is listening (used by Playwright / orchestrators). */
router.get('/live', (req, res) => {
  res.json({
    success: true,
    status: 'alive',
    service: 'Niolla Distributed Engine (NDE) API',
    timestamp: new Date().toISOString(),
  });
});

router.get('/', async (req, res, next) => {
  try {
    await pool.query('SELECT 1');
    res.json({
      success: true,
      status: 'healthy',
      service: 'Niolla Distributed Engine (NDE) API',
      timestamp: new Date().toISOString(),
      database: 'connected',
    });
  } catch (err) {
    res.status(503).json({
      success: false,
      status: 'unhealthy',
      service: 'Niolla Distributed Engine (NDE) API',
      timestamp: new Date().toISOString(),
      database: 'disconnected',
      error: err.message,
    });
  }
});

module.exports = router;
