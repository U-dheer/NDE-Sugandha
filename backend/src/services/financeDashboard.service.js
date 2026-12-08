const pool = require('../config/db');
const { lkTodayIso, lkMonthStartIso, LK_TS_DATE } = require('../utils/lkTime');

function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function getDashboard() {
  const today = lkTodayIso();
  const monthStart = lkMonthStartIso(today);
  const lkTodaySql = `(NOW() AT TIME ZONE 'Asia/Colombo')::date`;

  const [pending, dueToday, clearedMtd, bouncedMtd, handovers, statusMix, weekly] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(face_amount), 0) AS total
       FROM post_dated_cheques WHERE status = 'pending'`
    ),
    pool.query(
      `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(face_amount), 0) AS total
       FROM post_dated_cheques WHERE status = 'pending' AND cheque_date = $1::date`,
      [today]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(face_amount), 0) AS total
       FROM post_dated_cheques
       WHERE status = 'cleared' AND ${LK_TS_DATE('cleared_at')} >= $1::date`,
      [monthStart]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(face_amount), 0) AS total
       FROM post_dated_cheques
       WHERE status = 'bounced' AND ${LK_TS_DATE('bounced_at')} >= $1::date`,
      [monthStart]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS cnt FROM rep_cash_handovers WHERE status = 'open'`
    ),
    pool.query(
      `SELECT status, COUNT(*)::int AS cnt, COALESCE(SUM(face_amount), 0) AS total
       FROM post_dated_cheques
       WHERE status IN ('pending', 'cleared', 'bounced')
       GROUP BY status`
    ),
    pool.query(
      `SELECT to_char(cheque_date, 'IYYY-"W"IW') AS week_key,
              MIN(cheque_date) AS week_start,
              COUNT(*)::int AS cnt,
              COALESCE(SUM(face_amount), 0) AS total
       FROM post_dated_cheques
       WHERE status = 'pending'
         AND cheque_date >= (${lkTodaySql} - INTERVAL '8 weeks')
       GROUP BY week_key
       ORDER BY week_key ASC`
    ),
  ]);

  const kpis = {
    pendingCount: pending.rows[0].cnt,
    pendingTotal: r2(pending.rows[0].total),
    dueTodayCount: dueToday.rows[0].cnt,
    dueTodayTotal: r2(dueToday.rows[0].total),
    clearedMtdCount: clearedMtd.rows[0].cnt,
    clearedMtdTotal: r2(clearedMtd.rows[0].total),
    bouncedMtdCount: bouncedMtd.rows[0].cnt,
    bouncedMtdTotal: r2(bouncedMtd.rows[0].total),
    openHandovers: handovers.rows[0].cnt,
  };

  const statusChart = statusMix.rows.map((r) => ({
    status: r.status,
    count: r.cnt,
    total: r2(r.total),
  }));

  const weeklyPending = weekly.rows.map((r) => ({
    weekKey: r.week_key,
    weekStart: r.week_start ? String(r.week_start).slice(0, 10) : null,
    count: r.cnt,
    total: r2(r.total),
  }));

  return { kpis, statusChart, weeklyPending };
}

module.exports = { getDashboard };
