import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import '@picocss/pico/css/pico.jade.min.css';
import './index.css';
import { session } from './api';
import AuthPage from './AuthPage';
import MyEvents from './MyEvents';
import EventForm from './EventForm';
import ManageEvent from './ManageEvent';

function App() {
  const [user, setUser] = useState(session.get()?.user);
  if (!user) return <AuthPage role="organizer" title="🎟 Ticketly for Organizers" onLogin={(s) => setUser(s.user)} />;

  return (
    <BrowserRouter>
      <nav className="container">
        <ul><li><strong>🎟 Ticketly Organizer</strong></li></ul>
        <ul>
          <li><Link to="/">My events</Link></li>
          <li><Link to="/events/new">New event</Link></li>
          <li><a href="/" onClick={() => session.clear()}>Log out ({user.name})</a></li>
        </ul>
      </nav>
      <main className="container">
        <Routes>
          <Route path="/" element={<MyEvents />} />
          <Route path="/events/new" element={<EventForm />} />
          <Route path="/events/:id/edit" element={<EventForm />} />
          <Route path="/events/:id" element={<ManageEvent />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
