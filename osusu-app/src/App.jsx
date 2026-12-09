import { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { supabase, configured, PENDING_JOIN } from './lib/supabase.js';
import Auth from './pages/Auth.jsx';
import Home from './pages/Home.jsx';
import CreateCircle from './pages/CreateCircle.jsx';
import Circle from './pages/Circle.jsx';
import History from './pages/History.jsx';
import Join from './pages/Join.jsx';
import Profile from './pages/Profile.jsx';
import Terms from './pages/Terms.jsx';
import Admin from './pages/Admin.jsx';

export default function App() {
  const [session, setSession] = useState(undefined);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!configured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // Is this person an admin, or blocked? (Falls back to neither if the admin update isn't installed.)
  const [account, setAccount] = useState({ admin: false, blocked: false });
  const userId = session?.user?.id;
  useEffect(() => {
    if (!userId) { setAccount({ admin: false, blocked: false }); return; }
    supabase.rpc('my_account_status').then(({ data }) => {
      if (data) setAccount({ admin: !!data.admin, blocked: !!data.blocked, reason: data.reason || '' });
    });
  }, [userId]);

  // After signing in from an invite link, go back to the invite.
  useEffect(() => {
    if (!session) return;
    let code = null;
    try { code = localStorage.getItem(PENDING_JOIN); } catch { /* storage blocked */ }
    if (code && !location.pathname.startsWith('/join/')) {
      try { localStorage.removeItem(PENDING_JOIN); } catch { /* ignore */ }
      navigate(`/join/${code}`, { replace: true });
    }
  }, [session, location.pathname, navigate]);

  if (!configured) {
    return (
      <div className="page narrow">
        <h1 className="title">Osusu</h1>
        <div className="card pad">
          <p><strong>Almost there.</strong> This copy of Osusu is not connected to a database yet.</p>
          <p className="muted">Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> as
            environment variables (see the README), then deploy again.</p>
        </div>
      </div>
    );
  }
  if (session === undefined) return <div className="page center muted">Loading…</div>;

  if (!session) {
    return (
      <Routes>
        <Route path="/join/:code" element={<Join session={null} />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="*" element={<Auth />} />
      </Routes>
    );
  }

  if (account.blocked) {
    return (
      <div className="page narrow">
        <h1 className="title">Account suspended</h1>
        <div className="card pad stack">
          <p>Your Osusu account has been suspended{account.reason ? `: ${account.reason}` : '.'}</p>
          <p className="muted small">If you think this is a mistake, email <strong>osusu.help@gmail.com</strong>.</p>
          <button className="btn outline" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<Home session={session} isAdmin={account.admin} />} />
      <Route path="/new" element={<CreateCircle />} />
      <Route path="/c/:id" element={<Circle session={session} />} />
      <Route path="/c/:id/history" element={<History session={session} />} />
      <Route path="/join/:code" element={<Join session={session} />} />
      <Route path="/profile" element={<Profile session={session} isAdmin={account.admin} />} />
      <Route path="/admin" element={<Admin isAdmin={account.admin} />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
