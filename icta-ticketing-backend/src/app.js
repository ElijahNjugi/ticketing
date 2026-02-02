const express = require('express');
const cors = require('cors');
require('./jobs/slaMonitor');

const authRoutes = require('./routes/auth');
const ticketRoutes = require('./routes/tickets');
const slaRoutes = require('./routes/sla');
const delayRoutes = require('./routes/delays');
const slaActionsRoutes = require('./routes/slaActions');
const dashboardRoutes = require('./routes/dashboard');

const app = express();
app.use(cors({
  origin: 'http://localhost:5173',
  credentials: true
}));
app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/sla', slaRoutes);
app.use('/api/delays', delayRoutes);
app.use('/api/sla-actions', slaActionsRoutes);
app.use('/api/dashboard', dashboardRoutes);

app.get('/', (req, res) => {
  res.send('ICTA Ticketing Backend Running');
});

module.exports = app;
