import { Link } from 'react-router-dom';
import { formatDate, useApi } from './api';

export default function MyEvents() {
  const [events] = useApi('/events/mine');
  const total = (ev, key) => ev.ticketTypes.reduce((sum, t) => sum + t[key], 0);

  return (
    <>
      <h2>My events</h2>
      {events?.length === 0 && <p>You haven't created any events yet. <Link to="/events/new">Create one</Link></p>}
      {events?.length > 0 && (
        <table>
          <thead>
            <tr><th>Event</th><th>Date</th><th>Sold</th><th>Status</th></tr>
          </thead>
          <tbody>
            {events.map((ev) => (
              <tr key={ev.id}>
                <td><Link to={`/events/${ev.id}`}>{ev.title}</Link></td>
                <td>{formatDate(ev.date)}</td>
                <td>{total(ev, 'quantity') - total(ev, 'remaining')} / {total(ev, 'quantity')}</td>
                <td>{ev.cancelled ? 'Cancelled' : new Date(ev.date) < new Date() ? 'Past' : 'Upcoming'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
