import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, CATEGORIES } from './api';

// "2026-12-01T18:30:00Z" -> "2026-12-01T20:30" (local time, for <input type="datetime-local">)
const toLocalInput = (iso) => {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

const blankType = () => ({ name: '', price: '', quantity: '' });

const emptyEvent = {
  title: '', description: '', category: CATEGORIES[0], date: '', venue: '', imageUrl: null,
  ticketTypes: [blankType()],
};

// Used both to create (/events/new) and to edit (/events/:id/edit) an event.
export default function EventForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [ev, setEv] = useState(id ? null : emptyEvent);
  const [error, setError] = useState();

  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (id) api(`/events/${id}`).then((d) => setEv({ ...d.event, date: toLocalInput(d.event.date) })).catch(err => setError(err.message));
    else setEv(emptyEvent);
  }, [id]);
  if (!ev && error) return <p role="alert">{error}</p>;
  if (!ev) return <p aria-busy="true">Loading…</p>;

  const set = (e) => setEv({ ...ev, [e.target.name]: e.target.value });
  const setType = (i, field, value) =>
    setEv({ ...ev, ticketTypes: ev.ticketTypes.map((t, j) => (j === i ? { ...t, [field]: value } : t)) });

  async function upload(e) {
    if (!e.target.files.length) return;
    setUploading(true);
    const form = new FormData();
    form.append('file', e.target.files[0]);
    try {
      const { url } = await api('/images', { method: 'POST', body: form });
      setEv(current => ({ ...current, imageUrl: url }));
    } catch (err) {
      setError(err.message);
    } finally { setUploading(false); }
  }

  async function save(e) {
    e.preventDefault();
    const ticketTypes = ev.ticketTypes.map(t => ({
      ...t, name: t.name.trim(), price: Number(t.price), quantity: Number(t.quantity),
    }));
    const body = { ...ev, ticketTypes, date: new Date(ev.date).toISOString() };
    try {
      const saved = await api(id ? `/events/${id}` : '/events', { method: id ? 'PUT' : 'POST', body });
      navigate(`/events/${saved.id}`);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form onSubmit={save}>
      <h2>{id ? 'Edit event' : 'New event'}</h2>
      <label>Title <input name="title" value={ev.title} onChange={set} required /></label>
      <label>Description <textarea name="description" value={ev.description} onChange={set} rows={4} /></label>
      <div className="grid">
        <label>Category
          <select name="category" value={ev.category} onChange={set}>
            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Date and time <input type="datetime-local" name="date" value={ev.date} onChange={set} required /></label>
      </div>
      <label>Venue <input name="venue" value={ev.venue} onChange={set} required /></label>
      <label>Image <input type="file" disabled={uploading} accept="image/png,image/jpeg,image/webp" onChange={upload} /></label>
      {ev.imageUrl && <img className="cover" src={ev.imageUrl} alt="Event" />}

      <h4>Ticket types</h4>
      {ev.ticketTypes.map((t, i) => (
        <fieldset key={t.id ?? i}>
          <legend>Ticket type {i + 1}</legend>
          <div className="grid ticket-fields">
            <label>Ticket name
              <input placeholder="Regular or VIP" value={t.name} pattern=".*[^ ].*" required
                onChange={e => setType(i, 'name', e.target.value)} />
            </label>
            <label>Price per ticket ($)
              <input type="number" inputMode="decimal" min="0" step="0.01" required
                placeholder="e.g. 250" value={t.price} onChange={e => setType(i, 'price', e.target.value)} />
              <small>Enter 0 for free tickets.</small>
            </label>
            <label>Ticket quantity
              <input type="number" inputMode="numeric" min="1" max="2147483647" step="1" required
                placeholder="e.g. 100" value={t.quantity} onChange={e => setType(i, 'quantity', e.target.value)} />
              <small>Total capacity, including tickets sold.</small>
            </label>
          </div>
          {ev.ticketTypes.length > 1 && (
            <button type="button" className="secondary outline" aria-label={'Remove ticket type ' + (i + 1)}
              onClick={() => setEv({ ...ev, ticketTypes: ev.ticketTypes.filter((_, j) => j !== i) })}>Remove</button>
          )}
        </fieldset>
      ))}
      <button type="button" className="secondary" onClick={() => setEv({ ...ev, ticketTypes: [...ev.ticketTypes, blankType()] })}>
        + Add ticket type
      </button>
      <hr />
      {error && <p className="error">{error}</p>}
      <button disabled={uploading} type="submit">{id ? 'Save changes' : 'Create event'}</button>
    </form>
  );
}
