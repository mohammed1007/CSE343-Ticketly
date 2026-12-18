import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CATEGORIES, formatDate, money, useApi } from './api';

export default function Events() {
  const [filters, setFilters] = useState({ q: '', category: '', from: '', to: '' });
  const set = (e) => setFilters({ ...filters, [e.target.name]: e.target.value });

  // Dates are picked as local days and sent as exact instants.
  const query = new URLSearchParams({ q: filters.q, category: filters.category });
  if (filters.from) query.set('from', new Date(filters.from + 'T00:00').toISOString());
  if (filters.to) query.set('to', new Date(filters.to + 'T23:59:59').toISOString());
  const [events] = useApi('/events?' + query);

  return (
    <>
      <h2>Upcoming events</h2>
      <div className="grid">
        <input type="search" name="q" placeholder="Search events…" value={filters.q} onChange={set} />
        <select name="category" value={filters.category} onChange={set}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <input type="date" name="from" value={filters.from} onChange={set} aria-label="From date" />
        <input type="date" name="to" value={filters.to} onChange={set} aria-label="To date" />
      </div>

      {events?.length === 0 && <p>No events match your search.</p>}
      <div className="cards">
        {events?.map((ev) => (
          <Link key={ev.id} to={`/events/${ev.id}`} className="contrast">
            <article>
              {ev.imageUrl && <img className="cover" src={ev.imageUrl} alt="" />}
              <hgroup>
                <h4>{ev.title}</h4>
                <p>{formatDate(ev.date)} · {ev.venue}</p>
              </hgroup>
              <small>{ev.category} · from {money(Math.min(...ev.ticketTypes.map((t) => t.price)))}</small>
            </article>
          </Link>
        ))}
      </div>
    </>
  );
}
