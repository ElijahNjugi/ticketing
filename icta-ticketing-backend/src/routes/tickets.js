const express = require('express');
const router = express.Router();
const pool = require('../config/db');

const requireAuth = require('../middleware/requireAuth');
const requireRole = require('../middleware/requireRole'); // ✅ use requireRole

/**
 * CREATE TICKET
 * ADMIN ONLY
 * created_by from JWT
 */
router.post('/', requireAuth, requireRole('ADMIN'), async (req, res) => {
  try {
    const {
      title,
      description,
      location,
      severity_stars,
      assigned_company,
    } = req.body;

    if (!title || !description || !location || !severity_stars || !assigned_company) {
      return res.status(400).json({
        error: 'Missing required fields: title, description, location, severity_stars, assigned_company',
      });
    }

    const sev = Number(severity_stars);
    if (!Number.isInteger(sev) || sev < 1 || sev > 5) {
      return res.status(400).json({ error: 'severity_stars must be an integer between 1 and 5' });
    }

    const created_by = req.user.id;
    const ticketNumber = `ICTA-${Date.now()}`;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const ticketInsert = await client.query(
        `
        INSERT INTO tickets (
          ticket_number,
          title,
          description,
          location,
          severity_stars,
          created_by,
          assigned_company
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7)
        RETURNING *
        `,
        [ticketNumber, title, description, location, sev, created_by, assigned_company]
      );

      const ticket = ticketInsert.rows[0];

      // Attach SLA automatically (must find policy for severity)
      const slaAttach = await client.query(
        `
        INSERT INTO ticket_sla_tracking (
          ticket_id,
          sla_policy_id,
          start_time,
          expected_end_time,
          sla_status
        )
        SELECT
          $1,
          id,
          CURRENT_TIMESTAMP,
          CURRENT_TIMESTAMP + (duration_minutes || ' minutes')::INTERVAL,
          'ACTIVE'
        FROM sla_policies
        WHERE severity_stars = $2
        RETURNING *
        `,
        [ticket.id, sev]
      );

      if (slaAttach.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `No SLA policy found for severity ${sev}. Add it in sla_policies first.`,
        });
      }

      await client.query('COMMIT');
      res.status(201).json(ticket);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('CREATE TICKET ERROR:', error);
    res.status(500).json({ error: 'Failed to create ticket' });
  }
});

/**
 * GET ALL TICKETS
 * (optional) Admin/Regulator can view all
 * Contractors should NOT use this endpoint for their dashboard
 */
router.get('/', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM tickets ORDER BY created_at DESC`);
    res.json(rows);
  } catch (error) {
    console.error('GET TICKETS ERROR:', error);
    res.status(500).json({ error: 'Failed to fetch tickets' });
  }
});

/**
 * GET SINGLE TICKET
 */
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const { rows } = await pool.query(`SELECT * FROM tickets WHERE id = $1`, [id]);
    if (!rows.length) return res.status(404).json({ error: 'Ticket not found' });

    res.json(rows[0]);
  } catch (error) {
    console.error('GET TICKET ERROR:', error);
    res.status(500).json({ error: 'Failed to fetch ticket' });
  }
});

module.exports = router;
