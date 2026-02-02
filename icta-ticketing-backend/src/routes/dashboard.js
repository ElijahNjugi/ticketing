const express = require('express');
const router = express.Router();
const pool = require('../config/db');

const requireAuth = require('../middleware/requireAuth');
const requireAnyRole = require('../middleware/requireAnyRole');

function buildScope(req) {
  const role = req.user?.role;
  const org = req.user?.organization;

  const isAdminOrReg = role === 'ADMIN' || role === 'REGULATOR';
  const isContractor = role === 'CONTRACTOR';

  if (isAdminOrReg) {
    return { where: '', params: [] };
  }

  if (isContractor) {
    // safest: if org missing, return nothing
    if (!org) return { where: 'WHERE 1=0', params: [] };

    return { where: 'WHERE t.assigned_company = $1', params: [org] };
  }

  return { where: 'WHERE 1=0', params: [] };
}

function appendCondition(whereClause, extraCondition) {
  if (!whereClause || whereClause.trim() === '') {
    return `WHERE ${extraCondition}`;
  }
  // if whereClause already has WHERE, add AND
  return `${whereClause} AND ${extraCondition}`;
}

/**
 * GET /api/dashboard/summary
 */
router.get(
  '/summary',
  requireAuth,
  requireAnyRole('ADMIN', 'REGULATOR', 'CONTRACTOR'),
  async (req, res) => {
    try {
      const scope = buildScope(req);

      const totalTicketsQ = `
        SELECT COUNT(*)::int AS count
        FROM tickets t
        ${scope.where}
      `;

      const activeQ = `
        SELECT COUNT(*)::int AS count
        FROM tickets t
        JOIN ticket_sla_tracking s ON s.ticket_id = t.id
        ${appendCondition(scope.where, "s.sla_status = 'ACTIVE' AND s.actual_end_time IS NULL")}
      `;

      const pausedQ = `
        SELECT COUNT(*)::int AS count
        FROM tickets t
        JOIN ticket_sla_tracking s ON s.ticket_id = t.id
        ${appendCondition(scope.where, "s.sla_status = 'PAUSED' AND s.actual_end_time IS NULL")}
      `;

      const breachedQ = `
        SELECT COUNT(*)::int AS count
        FROM tickets t
        JOIN ticket_sla_tracking s ON s.ticket_id = t.id
        ${appendCondition(scope.where, "s.sla_status = 'BREACHED' AND s.actual_end_time IS NULL")}
      `;

      const pendingDelaysQ = `
        SELECT COUNT(*)::int AS count
        FROM tickets t
        JOIN delay_requests d ON d.ticket_id = t.id
        ${appendCondition(scope.where, "d.status = 'PENDING'")}
      `;

      const [
        totalTicketsResult,
        activeSLAsResult,
        pausedSLAsResult,
        breachedSLAsResult,
        pendingDelaysResult,
      ] = await Promise.all([
        pool.query(totalTicketsQ, scope.params),
        pool.query(activeQ, scope.params),
        pool.query(pausedQ, scope.params),
        pool.query(breachedQ, scope.params),
        pool.query(pendingDelaysQ, scope.params),
      ]);

      return res.json({
        totalTickets: totalTicketsResult.rows[0].count,
        activeSLAs: activeSLAsResult.rows[0].count,
        pausedSLAs: pausedSLAsResult.rows[0].count,
        breachedSLAs: breachedSLAsResult.rows[0].count,
        pendingDelays: pendingDelaysResult.rows[0].count,
      });
    } catch (error) {
      console.error('DASHBOARD SUMMARY ERROR:', error);
      return res.status(500).json({ error: 'Failed to fetch dashboard summary' });
    }
  }
);

/**
 * GET /api/dashboard/tickets
 */
router.get(
  '/tickets',
  requireAuth,
  requireAnyRole('ADMIN', 'CONTRACTOR', 'REGULATOR'),
  async (req, res) => {
    try {
      const scope = buildScope(req);

      const q = `
        SELECT
          t.id,
          t.ticket_number,
          t.title,
          t.location,
          t.severity_stars,
          t.created_at,
          t.assigned_company,

          s.sla_status,
          s.start_time,
          s.expected_end_time,
          s.actual_end_time,
          s.pause_start_time,
          s.paused_duration_minutes,

          EXISTS (
            SELECT 1
            FROM delay_requests d
            WHERE d.ticket_id = t.id
              AND d.status = 'PENDING'
          ) AS has_pending_delay,

          (
            SELECT d.reason_text
            FROM delay_requests d
            WHERE d.ticket_id = t.id
              AND d.status = 'PENDING'
            ORDER BY d.submitted_at DESC
            LIMIT 1
          ) AS pending_delay_reason

        FROM tickets t
        JOIN ticket_sla_tracking s ON s.ticket_id = t.id
        ${scope.where}
        ORDER BY t.created_at DESC
      `;

      const { rows } = await pool.query(q, scope.params);
      return res.json(rows);
    } catch (error) {
      console.error('DASHBOARD TICKETS ERROR:', error);
      return res.status(500).json({ error: 'Failed to fetch dashboard tickets' });
    }
  }
);

module.exports = router;
