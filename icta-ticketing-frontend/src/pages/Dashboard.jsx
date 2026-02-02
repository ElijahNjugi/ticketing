import { useEffect, useState } from 'react';
import api from '../api/axios';
import { getUser, logout } from '../utils/auth';

import AdminDashboard from './AdminDashboard';
import ContractorDashboard from './ContractorDashboard';
import RegulatorDashboard from './RegulatorDashboard';

export default function Dashboard() {
  const user = getUser();
  const role = user?.role;

  // Shared data
  const [summary, setSummary] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);

  // Live clock for SLA timers
  const [nowMs, setNowMs] = useState(Date.now());

  // Flash message shared across role dashboards
  const [msg, setMsg] = useState(null); // { type: 'success'|'error', text: string }

  const handleAuthFail = () => {
    logout();
    window.location.href = '/';
  };

  const fetchDashboard = async () => {
    try {
      const [summaryRes, ticketsRes] = await Promise.all([
        api.get('/dashboard/summary'),
        api.get('/dashboard/tickets'),
      ]);

      setSummary(summaryRes.data);
      setTickets(ticketsRes.data);
      setLoading(false);
    } catch (err) {
      console.error('DASHBOARD LOAD ERROR:', err);
      handleAuthFail();
    }
  };

  useEffect(() => {
    fetchDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  if (loading) return <p>Loading dashboard...</p>;
  if (!summary) return <p>Failed to load summary.</p>;

  return (
    <div style={{ padding: '20px' }}>
      {/* Header */}
      <div style={headerRow}>
        <h2>Dashboard</h2>

        <div>
          <span style={{ marginRight: 10 }}>
            {user?.email} ({user?.role})
          </span>

          <button
            onClick={() => {
              logout();
              window.location.href = '/';
            }}
            style={button}
          >
            Logout
          </button>
        </div>
      </div>

      <hr />

      {/* Flash message */}
      {msg && (
        <div
          style={{
            margin: '12px 0',
            padding: '10px 12px',
            borderRadius: 8,
            border: '1px solid #444',
            background:
              msg.type === 'success'
                ? 'rgba(0,255,0,0.06)'
                : 'rgba(255,0,0,0.06)',
          }}
        >
          {msg.text}
        </div>
      )}

      {/* Summary */}
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 10 }}>
        <Metric label="Total Tickets" value={summary.totalTickets} />
        <Metric label="Active SLAs" value={summary.activeSLAs} />
        <Metric label="Paused SLAs" value={summary.pausedSLAs} />
        <Metric label="Breached SLAs" value={summary.breachedSLAs} />
        <Metric label="Pending Delays" value={summary.pendingDelays} />
      </div>

      {/* Role dashboards */}
      {role === 'ADMIN' ? (
        <AdminDashboard
          summary={summary}
          tickets={tickets}
          nowMs={nowMs}
          onRefresh={fetchDashboard}
          onAuthFail={handleAuthFail}
          setMsg={setMsg}
        />
      ) : role === 'CONTRACTOR' ? (
        <ContractorDashboard
          tickets={tickets}
          nowMs={nowMs}
          onRefresh={fetchDashboard}
          onAuthFail={handleAuthFail}
          setMsg={setMsg}
        />
      ) : role === 'REGULATOR' ? (
        <RegulatorDashboard tickets={tickets} nowMs={nowMs} />
      ) : (
        <p>Unknown role. Please log in again.</p>
      )}
    </div>
  );
}

/* ---------------- small UI helpers ---------------- */

function Metric({ label, value }) {
  return (
    <div style={{ border: '1px solid #333', borderRadius: 10, padding: 12, minWidth: 160 }}>
      <div style={{ opacity: 0.75, fontSize: 12 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700 }}>{value}</div>
    </div>
  );
}

const headerRow = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
};

const button = {
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid #444',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
};
