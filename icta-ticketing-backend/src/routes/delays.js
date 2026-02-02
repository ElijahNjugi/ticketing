const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { v4: uuidv4 } = require('uuid');

const requireAuth = require('../middleware/requireAuth');
const requireRole = require('../middleware/requireRole');

/**
 * GET ALL DELAY REQUESTS (ADMIN ONLY)
 * Includes ticket info + submitter/reviewer details for UI
 */
router.get('/', requireAuth, requireRole('ADMIN'), async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        d.*,
        t.ticket_number,
        t.title AS ticket_title,
        su.full_name AS submitted_by_name,
        su.email     AS submitted_by_email,
        ru.full_name AS reviewed_by_name,
        ru.email     AS reviewed_by_email
      FROM delay_requests d
      JOIN tickets t ON t.id = d.ticket_id
      JOIN users  su ON su.id = d.submitted_by
      LEFT JOIN users ru ON ru.id = d.reviewed_by
      ORDER BY d.submitted_at DESC
    `);

    res.json(rows);
  } catch (error) {
    console.error('GET DELAYS ERROR:', error);
    res.status(500).json({ error: 'Failed to fetch delay requests' });
  }
});

/**
 * CREATE DELAY REQUEST
 * CONTRACTOR ONLY
 * Rules:
 * - Ticket must exist
 * - Ticket SLA must be ACTIVE (not PAUSED / BREACHED)
 * - Only one PENDING delay per ticket
 */
router.post('/', requireAuth, requireRole('CONTRACTOR'), async (req, res) => {
  const { ticket_id, reason_text } = req.body;
  const submitted_by = req.user.id;

  if (!ticket_id || !reason_text?.trim()) {
    return res.status(400).json({ error: 'ticket_id and reason_text are required' });
  }

  try {
    // 1) ticket exists
    const ticketCheck = await pool.query(
      `SELECT id FROM tickets WHERE id = $1 LIMIT 1`,
      [ticket_id]
    );
    if (ticketCheck.rowCount === 0) {
      return res.status(404).json({ error: 'Ticket not found' });
    }

    // 2) SLA must be ACTIVE
    const slaRow = await pool.query(
      `
      SELECT sla_status
      FROM ticket_sla_tracking
      WHERE ticket_id = $1
        AND actual_end_time IS NULL
      LIMIT 1
      `,
      [ticket_id]
    );

    if (slaRow.rowCount === 0) {
      return res.status(409).json({ error: 'No active SLA tracking row found for this ticket' });
    }

    const slaStatus = slaRow.rows[0].sla_status;
    if (slaStatus !== 'ACTIVE') {
      return res.status(409).json({
        error: `Cannot request delay when SLA is ${slaStatus}. Only ACTIVE tickets can request delay.`,
        sla_status: slaStatus
      });
    }

    // 3) prevent duplicate pending request
    const pendingCheck = await pool.query(
      `
      SELECT 1
      FROM delay_requests
      WHERE ticket_id = $1
        AND status = 'PENDING'
      LIMIT 1
      `,
      [ticket_id]
    );

    if (pendingCheck.rowCount > 0) {
      return res.status(409).json({ error: 'This ticket already has a pending delay request' });
    }

    // 4) create delay request
    const { rows } = await pool.query(
      `
      INSERT INTO delay_requests (
        id,
        ticket_id,
        submitted_by,
        reason_text,
        status,
        submitted_at
      )
      VALUES ($1, $2, $3, $4, 'PENDING', NOW())
      RETURNING *
      `,
      [uuidv4(), ticket_id, submitted_by, reason_text.trim()]
    );

    res.status(201).json(rows[0]);
  } catch (error) {
    console.error('CREATE DELAY ERROR:', error);
    res.status(500).json({ error: 'Failed to create delay request' });
  }
});

/**
 * APPROVE / REJECT DELAY + PAUSE SLA (transaction-safe)
 * ADMIN ONLY
 */
router.patch('/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
  const client = await pool.connect();

  try {
    const { id } = req.params;
    const { status } = req.body;
    const reviewed_by = req.user.id;

    if (!['APPROVED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ error: 'status must be APPROVED or REJECTED' });
    }

    await client.query('BEGIN');

    // 0) lock delay row
    const existing = await client.query(
      `
      SELECT id, ticket_id, status, reason_text
      FROM delay_requests
      WHERE id = $1
      FOR UPDATE
      `,
      [id]
    );

    if (existing.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Delay request not found' });
    }

    const current = existing.rows[0];

    if (current.status !== 'PENDING') {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Delay request already reviewed',
        current_status: current.status
      });
    }

    // 1) update delay request
    const delayResult = await client.query(
      `
      UPDATE delay_requests
      SET status = $1,
          reviewed_by = $2,
          reviewed_at = NOW()
      WHERE id = $3
      RETURNING *
      `,
      [status, reviewed_by, id]
    );

    const delay = delayResult.rows[0];

    // 2) if approved -> pause SLA (only if ACTIVE)
    if (status === 'APPROVED') {
      const slaRow = await client.query(
        `
        SELECT sla_status
        FROM ticket_sla_tracking
        WHERE ticket_id = $1
          AND actual_end_time IS NULL
        FOR UPDATE
        `,
        [delay.ticket_id]
      );

      if (slaRow.rowCount === 0) {
        throw new Error('No SLA tracking row found for this ticket');
      }

      const slaStatus = slaRow.rows[0].sla_status;

      if (slaStatus !== 'ACTIVE') {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Cannot approve delay: SLA not ACTIVE (current: ${slaStatus})`,
          sla_status: slaStatus
        });
      }

      const pauseResult = await client.query(
        `
        UPDATE ticket_sla_tracking
        SET sla_status = 'PAUSED',
            pause_start_time = NOW()
        WHERE ticket_id = $1
          AND actual_end_time IS NULL
          AND sla_status = 'ACTIVE'
        `,
        [delay.ticket_id]
      );

      if (pauseResult.rowCount === 0) {
        throw new Error('Failed to pause SLA (no rows updated)');
      }
    }

    // 3) audit log (use same transaction client)
    await client.query(
      `
      INSERT INTO audit_logs (action, entity_type, entity_id)
      VALUES ($1, $2, $3)
      `,
      [
        `Delay ${status.toLowerCase()} by ${req.user.email}. Reason: ${current.reason_text}`,
        'delay_request',
        delay.id
      ]
    );

    await client.query('COMMIT');

    res.json({
      message: `Delay ${status.toLowerCase()} successfully`,
      delay
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('DELAY REVIEW ERROR:', error);
    res.status(500).json({ error: 'Failed to review delay request' });
  } finally {
    client.release();
  }
});

module.exports = router;
