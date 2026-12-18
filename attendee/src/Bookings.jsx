import { QRCodeSVG } from 'qrcode.react';
import { Link } from 'react-router-dom';
import { api, formatDate, money, useApi } from './api';

export default function Bookings() {
  const [bookings, reload, error] = useApi('/bookings/mine');

  async function cancel(id) {
    if (!confirm('Cancel this booking?')) return;
    try {
      await api(`/bookings/${id}/cancel`, { method: 'POST' });
      reload();
    } catch (err) {
      alert(err.message);
    }
  }

  return (
    <>
      <h2>My bookings</h2>
      {error && <p role="alert">{error} <button onClick={reload}>Retry</button></p>}
      {!bookings && !error && <p aria-busy="true">Loading…</p>}
      {bookings?.length === 0 && <p>You have no bookings yet. <Link to="/">Browse events</Link></p>}
      {bookings?.map((b) => {
        const status = b.cancelled ? 'Cancelled' : b.eventCancelled ? 'Event cancelled' : null;
        return (
          <article key={b.id}>
            <header>
              <hgroup>
                <h4><Link to={`/events/${b.eventId}`}>{b.eventTitle}</Link></h4>
                <p>{formatDate(b.eventDate)} • {b.quantity} × {b.ticketTypeName} • {money(b.total)}</p>
              </hgroup>
            </header>
            {status ? <p className="error">{status}</p> : (
              <div className="cards">
                {b.tickets.map((t) => (
                  <figure key={t.code}>
                    <QRCodeSVG value={t.code} size={160} marginSize={2} bgColor="#fff" />
                    <figcaption><small>{t.checkedIn ? '✅ Checked in' : t.code}</small></figcaption>
                  </figure>
                ))}
              </div>
            )}
            {!status && Date.parse(b.eventDate) > Date.now() && !b.tickets.some(t => t.checkedIn) && (
              <footer>
                <button className="secondary outline" onClick={() => cancel(b.id)}>Cancel booking</button>
              </footer>
            )}
          </article>
        );
      })}
    </>
  );
}
