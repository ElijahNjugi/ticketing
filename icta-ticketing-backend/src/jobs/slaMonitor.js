const cron = require('node-cron');
const pool = require('../config/db');

const checkSLABreaches = async () => {
  try {
    const now = new Date();

    const { rows: activeSLAs } = await pool.query(`
      SELECT 
        s.id AS sla_id,
        s.ticket_id,
        s.expected_end_time,
        p.penalty_rate_per_hour
      FROM ticket_sla_tracking s
      JOIN sla_policies p ON s.sla_policy_id = p.id
      WHERE s.sla_status = 'ACTIVE'
        AND s.actual_end_time IS NULL
    `);

    for (const sla of activeSLAs) {
      if (now > sla.expected_end_time) {
        const hoursExceeded =
          (now - new Date(sla.expected_end_time)) / (1000 * 60 * 60);

        const penalty = Math.ceil(hoursExceeded) * sla.penalty_rate_per_hour;

        await pool.query(
          `
          UPDATE ticket_sla_tracking
          SET sla_status = 'BREACHED'
          WHERE id = $1
        `,
          [sla.sla_id]
        );

        await pool.query(
          `
          INSERT INTO audit_logs (action, entity_type, entity_id)
          VALUES ($1, $2, $3)
        `,
          [
            `SLA breached. Penalty applied: ${penalty}`,
            'ticket_sla',
            sla.ticket_id,
          ]
        );

        console.log(
          `SLA breached for ticket ${sla.ticket_id}. Penalty: ${penalty}`
        );
      }
    }
  } catch (error) {
    console.error('SLA Monitor Error:', error.message);
  }
};

// Runs every minute
cron.schedule('* * * * *', checkSLABreaches);

module.exports = checkSLABreaches;
