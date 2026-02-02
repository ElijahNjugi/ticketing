const jwt = require('jsonwebtoken');
const pool = require('../config/db');

module.exports = async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Bearer token' });
  }

  const token = header.slice('Bearer '.length);

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // decoded should contain at least user id
    const userId = decoded.id;
    if (!userId) return res.status(401).json({ error: 'Invalid token payload' });

    // Pull fresh user data from DB
    const userRes = await pool.query(
      `
      SELECT
        u.id,
        u.email,
        u.full_name,
        u.organization,
        r.name AS role
      FROM users u
      JOIN roles r ON r.id = u.role_id
      WHERE u.id = $1
      LIMIT 1
      `,
      [userId]
    );

    if (userRes.rowCount === 0) {
      return res.status(401).json({ error: 'User not found' });
    }

    req.user = userRes.rows[0]; // {id,email,full_name,organization,role}
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Invalid/expired token' });
  }
};
