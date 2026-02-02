import { useMemo, useState } from 'react';
import api from '../api/axios';

export default function ContractorDashboard({ tickets, nowMs, onRefresh, onAuthFail, setMsg }) {
  // Delay request UI
  const [delayReasonByTicket, setDelayReasonByTicket] = useState({});
  const [submittingDelayTicketId, setSubmittingDelayTicketId] = useState(null);

  // Pause UI (inline toggle per ticket)
  const [pauseOpenTicketId, setPauseOpenTicketId] = useState(null);
  const [pauseReasonByTicket, setPauseReasonByTicket] = useState({});

  // Generic action lock
  const [actingTicketId, setActingTicketId] = useState(null);

  const handleError = (err, fallbackMsg) => {
    console.error(fallbackMsg, err);
    const backendMsg = err?.response?.data?.error;
    setMsg({ type: 'error', text: backendMsg || fallbackMsg });
    if (err?.response?.status === 401) onAuthFail();
  };

  /* ---------------- Delay Request ---------------- */

  const handleRequestDelay = async (ticketId) => {
    const reason_text = (delayReasonByTicket[ticketId] || '').trim();
    if (!reason_text) {
      setMsg({ type: 'error', text: 'Please enter a delay reason before submitting.' });
      return;
    }

    setSubmittingDelayTicketId(ticketId);
    setMsg(null);

    try {
      await api.post('/delays', { ticket_id: ticketId, reason_text });
      setMsg({ type: 'success', text: 'Delay request submitted. Awaiting admin approval.' });

      setDelayReasonByTicket((prev) => ({ ...prev, [ticketId]: '' }));
      await onRefresh();
    } catch (err) {
      handleError(err, 'Failed to submit delay request.');
    } finally {
      setSubmittingDelayTicketId(null);
    }
  };

  /* ---------------- Pause / Resume / Complete ---------------- */

  const handlePause = async (ticketId) => {
    const reason = (pauseReasonByTicket[ticketId] || '').trim();
    if (!reason) {
      setMsg({ type: 'error', text: 'Pause reason is required.' });
      return;
    }

    setActingTicketId(ticketId);
    setMsg(null);

    try {
      // ✅ IMPORTANT: your backend expects { reason: "..." }
      await api.post(`/sla-actions/${ticketId}/pause`, { reason });

      setMsg({ type: 'success', text: 'SLA paused successfully.' });
      setPauseReasonByTicket((prev) => ({ ...prev, [ticketId]: '' }));
      setPauseOpenTicketId(null);

      await onRefresh();
    } catch (err) {
      handleError(err, 'Failed to pause SLA.');
    } finally {
      setActingTicketId(null);
    }
  };

  const handleResume = async (ticketId) => {
    setActingTicketId(ticketId);
    setMsg(null);

    try {
      await api.post(`/sla-actions/${ticketId}/resume`);
      setMsg({ type: 'success', text: 'SLA resumed successfully.' });
      await onRefresh();
    } catch (err) {
      handleError(err, 'Failed to resume SLA.');
    } finally {
      setActingTicketId(null);
    }
  };

  const handleComplete = async (ticketId) => {
    setActingTicketId(ticketId);
    setMsg(null);

    try {
      await api.post(`/sla-actions/${ticketId}/complete`);
      setMsg({ type: 'success', text: 'Ticket marked as completed. Timer stopped.' });
      await onRefresh();
    } catch (err) {
      handleError(err, 'Failed to complete ticket.');
    } finally {
      setActingTicketId(null);
    }
  };

  const sortedTickets = useMemo(() => {
    return [...tickets].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [tickets]);

  return (
    <div style={{ marginTop: 30 }}>
      <h3>Tickets (Contractor)</h3>

      {sortedTickets.length === 0 ? (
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
              <th style={th}>Contractor Actions</th>
              <th style={th}>Delay Request</th>
            </tr>
          </thead>

          <tbody>
            {sortedTickets.map((t) => {
              const busy = actingTicketId === t.id;

              const canPause = t.sla_status === 'ACTIVE';
              const canResume = t.sla_status === 'PAUSED';
              const canComplete = t.sla_status === 'ACTIVE' || t.sla_status === 'BREACHED';

              const canRequestDelay = t.sla_status === 'ACTIVE' && !t.has_pending_delay;

              return (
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

                  {/* Contractor Actions */}
                  <td style={td}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {canPause && (
                        <button
                          style={button}
                          disabled={busy}
                          onClick={() =>
                            setPauseOpenTicketId((prev) => (prev === t.id ? null : t.id))
                          }
                        >
                          {pauseOpenTicketId === t.id ? 'Close Pause' : 'Pause'}
                        </button>
                      )}

                      {canResume && (
                        <button
                          style={button}
                          disabled={busy}
                          onClick={() => handleResume(t.id)}
                        >
                          {busy ? 'Working...' : 'Resume'}
                        </button>
                      )}

                      {canComplete && (
                        <button
                          style={button}
                          disabled={busy}
                          onClick={() => handleComplete(t.id)}
                        >
                          {busy ? 'Working...' : 'Complete'}
                        </button>
                      )}

                      {t.sla_status === 'COMPLETED' && (
                        <span style={{ opacity: 0.75 }}>Completed</span>
                      )}
                    </div>

                    {/* Pause reason area (only when opened for this ticket) */}
                    {pauseOpenTicketId === t.id && (
                      <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                        <textarea
                          rows={2}
                          placeholder="Pause reason (required)..."
                          value={pauseReasonByTicket[t.id] || ''}
                          onChange={(e) =>
                            setPauseReasonByTicket((prev) => ({
                              ...prev,
                              [t.id]: e.target.value,
                            }))
                          }
                          style={textarea}
                        />
                        <button
                          style={button}
                          disabled={busy}
                          onClick={() => handlePause(t.id)}
                        >
                          {busy ? 'Working...' : 'Confirm Pause'}
                        </button>
                      </div>
                    )}
                  </td>

                  {/* Delay Request */}
                  <td style={td}>
                    {canRequestDelay ? (
                      <div style={{ display: 'grid', gap: 8 }}>
                        <textarea
                          rows={2}
                          placeholder="Reason for delay request..."
                          value={delayReasonByTicket[t.id] || ''}
                          onChange={(e) =>
                            setDelayReasonByTicket((prev) => ({
                              ...prev,
                              [t.id]: e.target.value,
                            }))
                          }
                          style={textarea}
                        />

                        <button
                          style={button}
                          disabled={submittingDelayTicketId === t.id}
                          onClick={() => handleRequestDelay(t.id)}
                        >
                          {submittingDelayTicketId === t.id ? 'Submitting...' : 'Request Delay'}
                        </button>
                      </div>
                    ) : (
                      <span style={{ opacity: 0.75 }}>
                        {t.has_pending_delay
                          ? `Pending: ${t.pending_delay_reason || 'Submitted'}`
                          : t.sla_status === 'PAUSED'
                          ? 'Not allowed (PAUSED)'
                          : t.sla_status === 'BREACHED'
                          ? 'Not allowed (BREACHED)'
                          : t.sla_status === 'COMPLETED'
                          ? 'Closed'
                          : 'Not allowed'}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* ---------------- styles + helpers ---------------- */

const table = { width: '100%', borderCollapse: 'collapse', marginTop: 10 };
const th = { textAlign: 'left', padding: 10, borderBottom: '1px solid #444' };
const td = { padding: 10, borderBottom: '1px solid #333', verticalAlign: 'top' };

const textarea = {
  width: '100%',
  padding: 8,
  borderRadius: 8,
  border: '1px solid #444',
  background: 'transparent',
  color: 'inherit',
};

const button = {
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid #444',
  background: 'transparent',
  color: 'inherit',
  cursor: 'pointer',
};

function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function getSlaTimerText(ticket, nowMs) {
  if (!ticket.expected_end_time) return '-';

  const expectedEndMs = new Date(ticket.expected_end_time).getTime();
  const actualEndMs = ticket.actual_end_time ? new Date(ticket.actual_end_time).getTime() : null;

  if (ticket.sla_status === 'COMPLETED') {
    return actualEndMs ? `COMPLETED at ${new Date(actualEndMs).toLocaleString()}` : 'COMPLETED';
  }

  if (ticket.sla_status === 'PAUSED') {
    return ticket.pause_start_time
      ? `PAUSED since ${new Date(ticket.pause_start_time).toLocaleString()}`
      : 'PAUSED';
  }

  if (ticket.sla_status === 'BREACHED') {
    // If later completed, freeze overdue at actual_end_time
    const endMs = actualEndMs || nowMs;
    const overdueSec = (endMs - expectedEndMs) / 1000;
    return `BREACHED (+${formatDuration(overdueSec)})`;
  }

  // ACTIVE
  const remainingSec = (expectedEndMs - nowMs) / 1000;
  if (remainingSec <= 0) return 'BREACHED (pending update)';
  return `${formatDuration(remainingSec)} left`;
}
