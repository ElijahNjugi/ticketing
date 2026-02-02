import { useEffect, useMemo, useState } from 'react';
import api from '../api/axios';

export default function AdminDashboard({ tickets, nowMs, onRefresh, onAuthFail, setMsg }) {
  const [delays, setDelays] = useState([]);
  const [delaysLoading, setDelaysLoading] = useState(false);
  const [reviewingDelayId, setReviewingDelayId] = useState(null);

  // ✅ Create ticket UI state
  const [showCreateTicket, setShowCreateTicket] = useState(false);
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [ticketForm, setTicketForm] = useState({
    title: '',
    description: '',
    location: '',
    severity_stars: 3,
    assigned_company: '',
  });

  const fetchDelays = async () => {
    setDelaysLoading(true);
    try {
      const res = await api.get('/delays');
      setDelays(res.data);
    } catch (err) {
      console.error('FETCH DELAYS ERROR:', err);
      const backendMsg = err?.response?.data?.error;
      setMsg({ type: 'error', text: backendMsg || 'Failed to load delay requests.' });
      if (err?.response?.status === 401) onAuthFail();
    } finally {
      setDelaysLoading(false);
    }
  };

  useEffect(() => {
    fetchDelays();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleReviewDelay = async (delayId, status) => {
    setReviewingDelayId(delayId);
    setMsg(null);

    try {
      await api.patch(`/delays/${delayId}`, { status });
      setMsg({ type: 'success', text: `Delay ${status.toLowerCase()} successfully.` });

      await Promise.all([onRefresh(), fetchDelays()]);
    } catch (err) {
      console.error('REVIEW DELAY ERROR:', err);
      const backendMsg = err?.response?.data?.error;
      setMsg({ type: 'error', text: backendMsg || 'Failed to review delay request.' });
      if (err?.response?.status === 401) onAuthFail();
    } finally {
      setReviewingDelayId(null);
    }
  };

  const pendingDelays = useMemo(() => delays.filter((d) => d.status === 'PENDING'), [delays]);

  // ✅ Create ticket handlers
  const handleTicketChange = (key, value) => {
    setTicketForm((prev) => ({ ...prev, [key]: value }));
  };

  const clearTicketForm = () => {
    setTicketForm({
      title: '',
      description: '',
      location: '',
      severity_stars: 3,
      assigned_company: '',
    });
  };

  const handleCreateTicket = async (e) => {
    e.preventDefault();
    setMsg(null);

    const payload = {
      title: ticketForm.title.trim(),
      description: ticketForm.description.trim(),
      location: ticketForm.location.trim(),
      severity_stars: Number(ticketForm.severity_stars),
      assigned_company: ticketForm.assigned_company.trim(),
    };

    if (!payload.title || !payload.description || !payload.location || !payload.assigned_company) {
      setMsg({ type: 'error', text: 'Fill in all fields before creating a ticket.' });
      return;
    }

    setCreatingTicket(true);
    try {
      await api.post('/tickets', payload);
      setMsg({ type: 'success', text: 'Ticket created successfully.' });

      clearTicketForm();
      setShowCreateTicket(false);

      await onRefresh(); // refresh summary + tickets list
    } catch (err) {
      console.error('CREATE TICKET ERROR:', err);
      const backendMsg = err?.response?.data?.error;
      setMsg({ type: 'error', text: backendMsg || 'Failed to create ticket.' });
      if (err?.response?.status === 401) onAuthFail();
    } finally {
      setCreatingTicket(false);
    }
  };

  return (
    <div style={{ marginTop: 30 }}>
      {/* ✅ Header row (ONLY title + button) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3>Tickets (Admin)</h3>

        <button onClick={() => setShowCreateTicket((v) => !v)} style={button}>
          {showCreateTicket ? 'Close' : '+ Create Ticket'}
        </button>
      </div>

      {/* ✅ Tickets table (BELOW the header row) */}
      {tickets.length === 0 ? (
        <p>No tickets found.</p>
      ) : (
        <table style={table}>
          <thead>
            <tr>
              <th style={th}>Ticket</th>
              <th style={th}>Title</th>
              <th style={th}>Location</th>
              <th style={th}>Severity</th>
              <th style={th}>Company</th>
              <th style={th}>SLA Status</th>
              <th style={th}>Expected End</th>
              <th style={th}>SLA Timer</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t.id}>
                <td style={td}>{t.ticket_number}</td>
                <td style={td}>{t.title}</td>
                <td style={td}>{t.location}</td>
                <td style={td}>{t.severity_stars}</td>
                <td style={td}>{t.assigned_company || '-'}</td>
                <td style={td}>{t.sla_status}</td>
                <td style={td}>
                  {t.expected_end_time ? new Date(t.expected_end_time).toLocaleString() : '-'}
                </td>
                <td style={td}>{getSlaTimerText(t, nowMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* ✅ Collapsible Create Ticket Form */}
      {showCreateTicket && (
        <div style={card}>
          <h3 style={{ marginTop: 0 }}>Create Ticket</h3>

          <form onSubmit={handleCreateTicket} style={{ display: 'grid', gap: 10 }}>
            <input
              style={input}
              placeholder="Title (e.g., National Fiber Link Down)"
              value={ticketForm.title}
              onChange={(e) => handleTicketChange('title', e.target.value)}
            />

            <textarea
              style={textarea}
              rows={3}
              placeholder="Description"
              value={ticketForm.description}
              onChange={(e) => handleTicketChange('description', e.target.value)}
            />

            <input
              style={input}
              placeholder="Location (e.g., Thika Road)"
              value={ticketForm.location}
              onChange={(e) => handleTicketChange('location', e.target.value)}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <select
                style={input}
                value={ticketForm.severity_stars}
                onChange={(e) => handleTicketChange('severity_stars', Number(e.target.value))}
              >
                <option value={1}>1 (Low)</option>
                <option value={2}>2</option>
                <option value={3}>3 (Medium)</option>
                <option value={4}>4</option>
                <option value={5}>5 (Critical)</option>
              </select>

              <input
                style={input}
                placeholder="Assigned Company (e.g., Fibernet / Safaricom / ICTA)"
                value={ticketForm.assigned_company}
                onChange={(e) => handleTicketChange('assigned_company', e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button style={button} disabled={creatingTicket} type="submit">
                {creatingTicket ? 'Creating...' : 'Create Ticket'}
              </button>

              <button style={button} type="button" disabled={creatingTicket} onClick={clearTicketForm}>
                Clear
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delay approvals (UNCHANGED) */}
      <div style={{ marginTop: 30 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3>Delay Requests (Admin)</h3>

          <button onClick={fetchDelays} style={button}>
            {delaysLoading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        <p style={{ opacity: 0.8 }}>
          Pending: <strong>{pendingDelays.length}</strong>
        </p>

        {delaysLoading ? (
          <p>Loading delays...</p>
        ) : delays.length === 0 ? (
          <p>No delay requests.</p>
        ) : (
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>Ticket</th>
                <th style={th}>Reason</th>
                <th style={th}>Submitted By</th>
                <th style={th}>Submitted At</th>
                <th style={th}>Status</th>
                <th style={th}>Reviewed By</th>
                <th style={th}>Reviewed At</th>
                <th style={th}>Admin Action</th>
              </tr>
            </thead>

            <tbody>
              {delays.map((d) => {
                const isPending = d.status === 'PENDING';
                const busy = reviewingDelayId === d.id;

                return (
                  <tr key={d.id}>
                    <td style={td}>
                      <div style={{ fontWeight: 600 }}>{d.ticket_number || '-'}</div>
                      <div style={{ opacity: 0.8, fontSize: 12 }}>{d.ticket_title || ''}</div>
                    </td>

                    <td style={td}>{d.reason_text}</td>

                    <td style={td}>
                      <div>{d.submitted_by_name || '-'}</div>
                      <div style={{ opacity: 0.8, fontSize: 12 }}>{d.submitted_by_email || ''}</div>
                    </td>

                    <td style={td}>{d.submitted_at ? new Date(d.submitted_at).toLocaleString() : '-'}</td>

                    <td style={td}>
                      <strong>{d.status}</strong>
                    </td>

                    <td style={td}>
                      <div>{d.reviewed_by_name || '-'}</div>
                      <div style={{ opacity: 0.8, fontSize: 12 }}>{d.reviewed_by_email || ''}</div>
                    </td>

                    <td style={td}>{d.reviewed_at ? new Date(d.reviewed_at).toLocaleString() : '-'}</td>

                    <td style={td}>
                      {isPending ? (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button style={button} disabled={busy} onClick={() => handleReviewDelay(d.id, 'APPROVED')}>
                            {busy ? 'Working...' : 'Approve'}
                          </button>

                          <button style={button} disabled={busy} onClick={() => handleReviewDelay(d.id, 'REJECTED')}>
                            {busy ? 'Working...' : 'Reject'}
                          </button>
                        </div>
                      ) : (
                        <span style={{ opacity: 0.7 }}>Reviewed</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

const table = { width: '100%', borderCollapse: 'collapse', marginTop: 10 };
const th = { textAlign: 'left', padding: 10, borderBottom: '1px solid #444' };
const td = { padding: 10, borderBottom: '1px solid #333', verticalAlign: 'top' };

const button = {
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid #444',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
};

const card = {
  marginTop: 12,
  border: '1px solid #333',
  borderRadius: 12,
  padding: 16,
  background: 'rgba(255,255,255,0.02)',
};

const input = {
  width: '100%',
  padding: '10px',
  borderRadius: 8,
  border: '1px solid #444',
  background: 'transparent',
  color: 'inherit',
};

const textarea = {
  width: '100%',
  padding: '10px',
  borderRadius: 8,
  border: '1px solid #444',
  background: 'transparent',
  color: 'inherit',
  resize: 'vertical',
};

/* ✅ Make sure this helper exists in this file or is imported */
function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;

  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function getSlaTimerText(ticket, nowMs) {
  const status = ticket.sla_status;
  if (!ticket.expected_end_time) return '-';

  const expectedEndMs = new Date(ticket.expected_end_time).getTime();

  if (status === 'PAUSED') {
    return ticket.pause_start_time
      ? `PAUSED since ${new Date(ticket.pause_start_time).toLocaleString()}`
      : 'PAUSED';
  }

  if (status === 'BREACHED') {
    const overdueSec = (nowMs - expectedEndMs) / 1000;
    return `BREACHED (+${formatDuration(overdueSec)})`;
  }

  const remainingSec = (expectedEndMs - nowMs) / 1000;
  if (remainingSec <= 0) return 'BREACHED (pending update)';
  return `${formatDuration(remainingSec)} left`;
}
