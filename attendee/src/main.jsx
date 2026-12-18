import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import '@picocss/pico/css/pico.violet.min.css';
import './index.css';
import { session } from './api';
import AuthPage from './AuthPage';
import Events from './Events';
import EventPage from './EventPage';
import Bookings from './Bookings';

function App() {
  const [user, setUser] = useState(session.get()?.user);
  if (!user) return <AuthPage role="attendee" title="🎟 Ticketly" onLogin={(s) => setUser(s.user)} />;

  return (
    <BrowserRouter>
      <nav className="container">
        <ul><li><strong>🎟 Ticketly</strong></li></ul>
        <ul>
          <li><Link to="/">Events</Link></li>
          <li><Link to="/bookings">My bookings</Link></li>
          <li><a href="/" onClick={() => session.clear()}>Log out ({user.name})</a></li>
        </ul>
      </nav>
      <main className="container">
        <Routes>
          <Route path="/" element={<Events />} />
          <Route path="/events/:id" element={<EventPage />} />
          <Route path="/bookings" element={<Bookings />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
