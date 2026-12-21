import { useState } from 'react';
import { api, session } from './api';

// Login + registration for one role ("attendee" or "organizer").
export default function AuthPage({ role, title, onLogin }) {
  const [isLogin, setIsLogin] = useState(true);
  const [error, setError] = useState();

  async function submit(e) {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.target));
    try {
      const s = await api(isLogin ? '/auth/login' : '/auth/register', { method: 'POST', body: { ...form, role } });
      session.set(s);
      onLogin(s);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="container narrow">
      <aside className="marquee">
        <strong>Ticketly</strong>
        <div><h1>Find your next night out.</h1><p>Explore events and keep your tickets in one place.</p></div>
        <span aria-hidden="true" className="pass-art">ADMIT ONE</span>
      </aside>
      <article>
        <hgroup>
          <h2>Attendee portal</h2>
          <p>{isLogin ? 'Log in to continue' : 'Create your account'}</p>
        </hgroup>
        <form onSubmit={submit}>
          {!isLogin && <label>Full name<input name="name" placeholder="Full name" required /></label>}
          <label>Email address<input name="email" type="email" placeholder="Email" required /></label>
          <label>Password<input name="password" type="password" placeholder="Password" minLength={6} required /></label>
          {error && <p className="error">{error}</p>}
          <button type="submit">{isLogin ? 'Log in' : 'Create account'}</button>
        </form>
        <button className="secondary outline" onClick={() => { setIsLogin(!isLogin); setError(); }}>
          {isLogin ? "Don't have an account? Register" : 'Already have an account? Log in'}
        </button>
      </article>
    </main>
  );
}
