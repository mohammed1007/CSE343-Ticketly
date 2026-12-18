import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Scanner } from '@yudiel/react-qr-scanner';
import { api, formatDate, money, useApi } from './api';

export default function ManageEvent() {
  const { id } = useParams();
  const [data, reloadEvent] = useApi(`/events/${id}`);
  const [rows, reloadBookings] = useApi(`/events/${id}/bookings`);
  if (!data || !rows) return <p aria-busy="true">Loading…</p>;
  const ev = data.event;

  async function cancelEvent() {
    if (!confirm('Cancel this event? Attendees will see it as cancelled.')) return;
    await api(`/events/${id}/cancel`, { method: 'POST' });
    reloadEvent();
  }

  async function flagNoShow(attendeeId) {
    await api('/flags', { method: 'POST', body: { targetUserId: attendeeId, eventId: id, reason: 'No-show' } });
    reloadBookings();
  }

  return (
    <>
      <hgroup>
        <h2>{ev.title} {ev.cancelled && <small className="error">(cancelled)</small>}</h2>
        <p>{formatDate(ev.date)} · {ev.venue} · {ev.category}</p>
      </hgroup>
      <p>
        {ev.ticketTypes.map((t) => `${t.name}: ${t.quantity - t.remaining}/${t.quantity} sold`).join(' · ')}
      </p>
      {!ev.cancelled && (
        <div role="group">
          <Link role="button" className="secondary" to={`/events/${id}/edit`}>Edit event</Link>
          <button className="secondary outline" onClick={cancelEvent}>Cancel event</button>
        </div>
      )}

      {!ev.cancelled && <CheckIn eventId={id} onCheckedIn={reloadBookings} />}

      <h3>Bookings and attendees</h3>
      {rows.length === 0 ? <p>No bookings yet.</p> : (
        <div className="overflow-auto">
          <table>
            <thead>
              <tr><th>Attendee</th><th>Tickets</th><th>Total</th><th>Checked in</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map(({ booking: b, attendeeFlags }) => (
                <tr key={b.id}>
                  <td>{b.attendeeName} {attendeeFlags > 0 && <small className="error">({attendeeFlags} flags)</small>}</td>
                  <td>{b.quantity} × {b.ticketTypeName}</td>
                  <td>{money(b.total)}</td>
                  <td>{b.tickets.filter((t) => t.checkedIn).length} / {b.quantity}</td>
                  <td>{b.cancelled ? 'Cancelled' : 'Active'}</td>
                  <td>
                    {!b.cancelled && !b.tickets.some((t) => t.checkedIn) && (
                      <button className="outline secondary" onClick={() => flagNoShow(b.attendeeId)}>Flag no-show</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// Scan a ticket's QR code with the camera (or type its code) to mark it as used.
function CheckIn({ eventId, onCheckedIn }) {
  const [scanning, setScanning] = useState(false);
  const [code, setCode] = useState('');
  const [result, setResult] = useState();

  async function checkIn(value) {
    try {
      const r = await api(`/events/${eventId}/checkin`, { method: 'POST', body: { code: value } });
      setResult({ ok: true, text: `✅ ${r.attendeeName} checked in (${r.ticketTypeName})` });
      onCheckedIn();
    } catch (err) {
      setResult({ ok: false, text: `❌ ${err.message}` });
    }
    setCode('');
  }

  return (
    <article>
      <h4>Check in attendees</h4>
      <form role="group" onSubmit={(e) => { e.preventDefault(); checkIn(code); }}>
        <input placeholder="Ticket code" value={code} onChange={(e) => setCode(e.target.value)} required />
        <button>Check in</button>
        <button type="button" className="secondary" onClick={() => setScanning(!scanning)}>
          {scanning ? 'Stop camera' : '📷 Scan QR'}
        </button>
      </form>
      {scanning && <Scanner onScan={(codes) => checkIn(codes[0].rawValue)} />}
      {result && <p className={result.ok ? '' : 'error'}>{result.text}</p>}
    </article>
  );
}
