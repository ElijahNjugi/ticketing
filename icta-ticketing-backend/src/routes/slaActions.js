const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { v4: uuidv4 } = require('uuid');

const requireAuth = require('../middleware/requireAuth');
const requireAnyRole = require('../middleware/requireAnyRole');

/**
 * Enforce scope:
 * - ADMIN can act on any ticket
 * - CONTRACTOR can only act on tickets assigned to their organization
 */
async function assertTicketScope(client, req, ticketId) {
  const role = req.user?.role;
  const org = req.user?.organization;

  if (role === 'ADMIN') return;

  if (role === 'CONTRACTOR') {
    if (!org) {
      const err = new Error('Missing organization');
      err.statusCode = 403;
      throw err;
    }

    const check = await client.query(
      `SELECT 1 FROM tickets WHERE id = $1 AND assigned_company = $2`,
      [ticketId, org]
    );

    if (check.rowCount === 0) {
      const err = new Error('Not allowed for this ticket');
      err.statusCode = 403;
      throw err;
    }
    return;
  }

  const err = new Error('Not allowed');
  err.statusCode = 403;
  throw err;
}

/**
 * PAUSE SLA
 * Allowed: ADMIN, CONTRACTOR
 * Policy: only ACTIVE + not completed
 * Body: { reason_text }
 */
router.post(
  '/:ticketId/pause',
  requireAuth,
  requireAnyRole('ADMIN', 'CONTRACTOR'),
  async (req, res) => {
    const client = await pool.connect();
    try {
      const { ticketId } = req.params;
      const reason_text = (req.body?.reason_text || '').trim();

      if (!reason_text) {
        return res.status(400).json({ error: 'reason_text is required' });
      }

      await client.query('BEGIN');

      // scope check
      await assertTicketScope(client, req, ticketId);

      // lock SLA row
      const slaRow = await client.query(
        `
        SELECT sla_status, actual_end_time
        FROM ticket_sla_tracking
        WHERE ticket_id = $1
        FOR UPDATE
        `,
        [ticketId]
      );

      if (slaRow.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'SLA row not found for ticket' });
      }

      const sla = slaRow.rows[0];

      if (sla.actual_end_time) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Ticket already completed' });
      }

      if (sla.sla_status !== 'ACTIVE') {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Cannot pause: SLA must be ACTIVE (current: ${sla.sla_status})`,
          sla_status: sla.sla_status,
        });
      }

      // set paused on tracking
      await client.query(
        `
        UPDATE ticket_sla_tracking
        SET sla_status = 'PAUSED',
            pause_start_time = NOW()
        WHERE ticket_id = $1
          AND actual_end_time IS NULL
          AND sla_status = 'ACTIVE'
        `,
        [ticketId]
      );

      // log pause event
      await client.query(
        `
        INSERT INTO sla_pause_events (
          id,
          ticket_id,
          paused_by,
          reason_text,
          pause_start_time,
          created_at
        )
        VALUES ($1, $2, $3, $4, NOW(), NOW())
        `,
        [uuidv4(), ticketId, req.user.id, reason_text]
      );

      await client.query('COMMIT');
      return res.json({ message: 'SLA paused successfully' });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('SLA PAUSE ERROR:', error);

      const code = error.statusCode || 500;
      return res.status(code).json({ error: error.message || 'Failed to pause SLA' });
    } finally {
      client.release();
    }
  }
);

/**
 * RESUME SLA
 * Allowed: ADMIN, CONTRACTOR
 * Policy: only PAUSED + not completed
 */
router.post(
  '/:ticketId/resume',
  requireAuth,
  requireAnyRole('ADMIN', 'CONTRACTOR'),
  async (req, res) => {
    const client = await pool.connect();
    try {
      const { ticketId } = req.params;

      await client.query('BEGIN');

      // scope check
      await assertTicketScope(client, req, ticketId);

      // lock SLA row
      const slaRow = await client.query(
        `
        SELECT sla_status, pause_start_time, actual_end_time
        FROM ticket_sla_tracking
        WHERE ticket_id = $1
        FOR UPDATE
        `,
        [ticketId]
      );

      if (slaRow.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'SLA row not found for ticket' });
      }

      const sla = slaRow.rows[0];

      if (sla.actual_end_time) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Ticket already completed' });
      }

      if (sla.sla_status !== 'PAUSED') {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Cannot resume: SLA must be PAUSED (current: ${sla.sla_status})`,
          sla_status: sla.sla_status,
        });
      }

      const pauseStart = sla.pause_start_time;
      if (!pauseStart) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'pause_start_time missing; cannot resume safely' });
      }

      // compute paused minutes
      const pausedMinutesResult = await client.query(
        `SELECT EXTRACT(EPOCH FROM (NOW() - $1)) / 60 AS paused_minutes`,
        [pauseStart]
      );

      const pausedMinutes = Math.ceil(Number(pausedMinutesResult.rows[0].paused_minutes || 0));

      // update SLA tracking: add paused duration + extend expected end + resume
      await client.query(
        `
        UPDATE ticket_sla_tracking
        SET
          paused_duration_minutes = COALESCE(paused_duration_minutes, 0) + $1,
          expected_end_time = expected_end_time + ($1 || ' minutes')::INTERVAL,
          pause_start_time = NULL,
          sla_status = 'ACTIVE'
        WHERE ticket_id = $2
          AND actual_end_time IS NULL
          AND sla_status = 'PAUSED'
        `,
        [pausedMinutes, ticketId]
      );

      // close latest open pause event
      await client.query(
        `
        UPDATE sla_pause_events
        SET pause_end_time = NOW(),
            paused_minutes = $1
        WHERE id = (
          SELECT id
          FROM sla_pause_events
          WHERE ticket_id = $2
            AND pause_end_time IS NULL
          ORDER BY pause_start_time DESC
          LIMIT 1
        )
        `,
        [pausedMinutes, ticketId]
      );

      await client.query('COMMIT');
      return res.json({
        message: 'SLA resumed successfully',
        paused_minutes_added: pausedMinutes,
      });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('SLA RESUME ERROR:', error);

      const code = error.statusCode || 500;
      return res.status(code).json({ error: error.message || 'Failed to resume SLA' });
    } finally {
      client.release();
    }
  }
);

/**
 * COMPLETE TICKET (stop SLA timer)
 * Allowed: ADMIN, CONTRACTOR
 * Policy: allow complete if ACTIVE or BREACHED
 * (If you want to allow completing while PAUSED, see note below)
 */
router.post(
  '/:ticketId/complete',
  requireAuth,
  requireAnyRole('ADMIN', 'CONTRACTOR'),
  async (req, res) => {
    const client = await pool.connect();
    try {
      const { ticketId } = req.params;

      await client.query('BEGIN');

      // scope check
      await assertTicketScope(client, req, ticketId);

      // lock SLA row
      const slaRow = await client.query(
        `
        SELECT sla_status, actual_end_time
        FROM ticket_sla_tracking
        WHERE ticket_id = $1
        FOR UPDATE
        `,
        [ticketId]
      );

      if (slaRow.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'SLA row not found for ticket' });
      }

      const sla = slaRow.rows[0];

      if (sla.actual_end_time) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Ticket already completed/closed' });
      }

      if (!['ACTIVE', 'BREACHED'].includes(sla.sla_status)) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Cannot complete ticket while SLA is ${sla.sla_status}`,
          sla_status: sla.sla_status,
        });
      }

      // stop SLA forever
      await client.query(
        `
        UPDATE ticket_sla_tracking
        SET actual_end_time = NOW(),
            sla_status = 'COMPLETED',
            pause_start_time = NULL
        WHERE ticket_id = $1
          AND actual_end_time IS NULL
        `,
        [ticketId]
      );

      // close open pause event if any (optional safety)
      await client.query(
        `
        UPDATE sla_pause_events
        SET pause_end_time = NOW(),
            paused_minutes = COALESCE(paused_minutes, 0)
        WHERE ticket_id = $1
          AND pause_end_time IS NULL
        `,
        [ticketId]
      );

      await client.query('COMMIT');
      return res.json({ message: 'Ticket marked as completed. SLA stopped.' });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('SLA COMPLETE ERROR:', error);

      const code = error.statusCode || 500;
      return res.status(code).json({ error: error.message || 'Failed to complete ticket' });
    } finally {
      client.release();
    }
  }
);

module.exports = router;
