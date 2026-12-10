import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase.js';
import { TopBar, ErrorNote } from '../components/ui.jsx';

export default function Profile({ session, isAdmin }) {
  const me = session.user.id;
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [reminders, setReminders] = useState(true);
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('profiles').select('full_name, pay_handle, email_reminders').eq('id', me).maybeSingle().then(({ data, error }) => {
      if (error) setError(errorText(error));
      else if (data) { setName(data.full_name || ''); setHandle(data.pay_handle || ''); setReminders(data.email_reminders !== false); }
    });
  }, [me]);

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError(''); setMsg('');
    const { error } = await supabase.from('profiles')
      .update({ full_name: name.trim(), pay_handle: handle.trim() || null, email_reminders: reminders }).eq('id', me);
    setBusy(false);
    if (error) setError(errorText(error)); else setMsg('Saved.');
  }

  async function changePassword(e) {
    e.preventDefault();
    setBusy(true); setError(''); setMsg('');
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) setError(errorText(error)); else { setPassword(''); setMsg('Password updated.'); }
  }

  return (
    <div className="page">
      <TopBar back="/" title="Your profile" sub={session.user.email} />
      <ErrorNote text={error} />
      {msg ? <div className="info" role="status">{msg}</div> : null}
      <form className="card pad stack" onSubmit={save}>
        <label className="field">
          <span>Your name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </label>
        <label className="field">
          <span>How members pay you</span>
          <input value={handle} onChange={(e) => setHandle(e.target.value)} maxLength={120}
            placeholder="e.g. Zelle: 325-555-0100, Opay: 0812 345 6789 or MoMo: 024 123 4567" />
        </label>
        {handle.trim() && !/[a-z]/i.test(handle) ? (
          <div className="note-warn small">Add which app this is for, e.g. <strong>Zelle: {handle.trim()}</strong>, so members know how to pay you.</div>
        ) : null}
        <div className="muted small">Members of your circles see this when it's your turn to receive. You need it to join a circle.</div>
        <label className="check">
          <input type="checkbox" checked={reminders} onChange={(e) => setReminders(e.target.checked)} />
          <span>Email me payment reminders and alerts</span>
        </label>
        <button className="btn primary" disabled={busy}>Save</button>
      </form>

      <form className="card pad stack section" onSubmit={changePassword}>
        <label className="field">
          <span>New password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            minLength={6} required autoComplete="new-password" />
        </label>
        <button className="btn outline" disabled={busy}>Change password</button>
      </form>

      {isAdmin ? <Link to="/admin" className="btn primary section">Admin dashboard</Link> : null}
      <button className="btn outline section" onClick={() => supabase.auth.signOut()}>Sign out</button>
      <Link to="/terms" className="small muted center-text">Terms of use and privacy</Link>
    </div>
  );
}
