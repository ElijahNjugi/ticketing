const express = require('express');
const router = express.Router();
const pool = require('../config/db');

/**
 * GET SLA STATUS BY TICKET ID
 */
router.get('/:ticketId', async (req, res) => {
  try {
    const { ticketId } = req.params;

    const { rows } = await pool.query(
      `
      SELECT
        t.ticket_number,
        t.severity_stars,
        s.start_time,
        s.expected_end_time,
        s.actual_end_time,
        s.sla_status
      FROM tickets t
      JOIN ticket_sla_tracking s ON t.id = s.ticket_id
      WHERE t.id = $1
      `,
      [ticketId]
    );

    if (!rows.length) {
      return res.status(404).json({ error: 'SLA not found for ticket' });
    }

    res.json(rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch SLA status' });
  }
});

module.exports = router;
