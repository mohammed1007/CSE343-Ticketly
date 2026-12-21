import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, formatDate, money, useApi } from './api';

export default function EventPage() {
  const { id } = useParams();
  const [data, reload, failure] = useApi(`/events/${id}`);
  if (failure) return <p role="alert">{failure} <button onClick={reload}>Retry</button></p>;
  if (!data) return <p aria-busy="true">Loading…</p>;
  const ev = data.event;

  return (
    <>
      {ev.imageUrl && <img className="cover" src={ev.imageUrl} alt="" />}
      <hgroup>
        <h2>{ev.title}</h2>
        <p>{formatDate(ev.date)} • {ev.venue} • {ev.category}</p>
      </hgroup>
      {ev.cancelled && <p className="error"><strong>This event was cancelled by the organizer.</strong></p>}
      <p>{ev.description}</p>
      <p>
        <small>
          Organized by {ev.organizerName} ({data.organizerFlags} flags) •{' '}
          {data.rating ? `★ ${data.rating.toFixed(1)} from ${data.ratingCount} ratings` : 'No ratings yet'}
        </small>
      </p>

      {!ev.cancelled && Date.parse(ev.date) > Date.now() && <BookTickets key={id} ev={ev} onRefresh={reload} />}
      <div className="grid">
        <RateEvent id={id} onRated={reload} />
        <FlagOrganizer ev={ev} />
      </div>
      <Comments id={id} />
    </>
  );
}

function BookTickets({ ev, onRefresh }) {
  const navigate = useNavigate();
  const [typeId, setTypeId] = useState(ev.ticketTypes.find(t => t.remaining)?.id);
  const [quantity, setQuantity] = useState(1);
  const [checkout, setCheckout] = useState(false);
  const [error, setError] = useState();
  const type = ev.ticketTypes.find(t => t.id === typeId && t.remaining > 0)
    ?? (!checkout ? ev.ticketTypes.find(t => t.remaining > 0) : undefined);

  const [pending, setPending] = useState(false);
  const valid = Number.isInteger(quantity) && quantity >= 1 && quantity <= Math.min(10, type?.remaining ?? 0);
  async function pay() {
    if (pending || !valid) return;
    setPending(true);
    try {
      await api('/bookings', { method: 'POST', body: { eventId: ev.id, ticketTypeId: type.id, quantity } });
      navigate('/bookings');
    } catch (err) {
      setError(err.message);
      setCheckout(false);
      setQuantity(1);
      await onRefresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <article>
      <h4>Tickets</h4>
      {ev.ticketTypes.map((t) => (
        <label key={t.id}>
          <input type="radio" name="type" checked={t.id === type?.id}
            disabled={pending || checkout || t.remaining === 0}
            onChange={() => {
              setTypeId(t.id);
              setQuantity(1);
              setError(undefined);
            }} />
          {t.name} — {money(t.price)} <small>({t.remaining === 0 ? 'sold out' : `${t.remaining} left`})</small>
        </label>
      ))}
      {!ev.ticketTypes.some(t => t.remaining > 0) && <p role="status">Sold out</p>}
      <div role="group">
        <input type="number" min={1} max={Math.min(10, type?.remaining ?? 0)}
          value={quantity} disabled={pending || checkout || !type}
          onChange={(e) => setQuantity(+e.target.value)} aria-label="Quantity" />
        <button onClick={() => {
          setTypeId(type.id);
          setError(undefined);
          setCheckout(true);
        }} disabled={pending || checkout || !valid}>Book</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      {/* Simulated checkout: no payment gateway, the "Pay" button just confirms the booking. */}
      <dialog open={checkout}>
        <article>
          <h3>Checkout</h3>
          <p>{quantity} × {type?.name} for <strong>{ev.title}</strong></p>
          <p>Total: <strong>{money((type?.price ?? 0) * quantity)}</strong></p>
          <small>This is a simulated payment. No card is charged.</small>
          <footer>
            <button className="secondary" disabled={pending} onClick={() => setCheckout(false)}>Back</button>
            <button disabled={pending || !valid} onClick={pay}>Pay</button>
          </footer>
        </article>
      </dialog>
    </article>
  );
}

function RateEvent({ id, onRated }) {
  const [message, setMessage] = useState();
  async function rate(stars) {
    try {
      await api(`/events/${id}/rating`, { method: 'PUT', body: { stars } });
      setMessage(`You rated this event ${stars}★`);
      onRated();
    } catch (err) {
      setMessage(err.message);
    }
  }
  return (
    <article>
      <h4>Rate this event</h4>
      <div role="group">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} className="outline" onClick={() => rate(n)}>{n}★</button>)}
      </div>
      {message && <small>{message}</small>}
    </article>
  );
}

function FlagOrganizer({ ev }) {
  const [message, setMessage] = useState();
  async function flag(e) {
    e.preventDefault();
    const reason = new FormData(e.target).get('reason');
    try {
      await api('/flags', { method: 'POST', body: { targetUserId: ev.organizerId, eventId: ev.id, reason } });
      setMessage('Thanks, the organizer has been flagged.');
    } catch (err) {
      setMessage(err.message);
    }
  }
  return (
    <article>
      <h4>Report the organizer</h4>
      <form onSubmit={flag} role="group">
        <select name="reason">
          <option>Cancelled without notice</option>
          <option>Misrepresented the event</option>
        </select>
        <button className="secondary">Flag</button>
      </form>
      {message && <small>{message}</small>}
    </article>
  );
}

function Comments({ id }) {
  const [comments, reload, failure] = useApi(`/events/${id}/comments`);
  const [text, setText] = useState('');
  const [summary, setSummary] = useState();
  const [summarizing, setSummarizing] = useState(false);

  async function post(e) {
    e.preventDefault();
    try {
      await api(`/events/${id}/comments`, { method: 'POST', body: { text } });
      setSummary('');
    } catch (err) { setSummary(err.message); return; }
    setText('');
    reload();
  }

  async function summarize() {
    setSummarizing(true);
    try { setSummary((await api(`/events/${id}/summary`)).summary); }
    catch (err) { setSummary(err.message); }
    finally { setSummarizing(false); }
  }

  return (
    <section>
      <h3>Comments</h3>{failure && <p role="alert">{failure}</p>}
      <button className="outline" onClick={summarize} aria-busy={summarizing} disabled={summarizing}>✨ Summarize comments with AI</button>
      {summary && <blockquote>{summary}</blockquote>}

      <form onSubmit={post}>
        <textarea maxLength={2000} placeholder="Share your thoughts…" value={text} onChange={(e) => setText(e.target.value)} required />
        <button>Post comment</button>
      </form>
      {comments?.map((c) => (
        <blockquote key={c.id}>
          {c.text}
          <footer><cite>— {c.userName}, {formatDate(c.createdAt)}</cite></footer>
        </blockquote>
      ))}
    </section>
  );
}
