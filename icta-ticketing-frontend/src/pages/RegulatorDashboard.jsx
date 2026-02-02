export default function RegulatorDashboard({ tickets }) {
  return (
    <div style={{ marginTop: 30 }}>
      <h3>Tickets (Regulator)</h3>
      <p style={{ opacity: 0.8 }}>
        Read-only view. Later we can add export (CSV/PDF) and compliance reports.
      </p>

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
              <th style={th}>SLA Status</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((t) => (
              <tr key={t.id}>
                <td style={td}>{t.ticket_number}</td>
                <td style={td}>{t.title}</td>
                <td style={td}>{t.location}</td>
                <td style={td}>{t.severity_stars}</td>
                <td style={td}>{t.sla_status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const table = { width: '100%', borderCollapse: 'collapse', marginTop: 10 };
const th = { textAlign: 'left', padding: 10, borderBottom: '1px solid #444' };
const td = { padding: 10, borderBottom: '1px solid #333' };
