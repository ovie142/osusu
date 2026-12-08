import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase.js';
import { money, FREQ_LABEL, formatDate } from '../lib/rounds.js';
import { PENDING_JOIN } from '../lib/supabase.js';
import Auth from './Auth.jsx';
import { TopBar, ErrorNote } from '../components/ui.jsx';

export default function Join({ session }) {
  const { code } = useParams();
  const navigate = useNavigate();
  const [preview, setPreview] = useState(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!session) {
      try { localStorage.setItem(PENDING_JOIN, code); } catch { /* storage blocked */ }
      return;
    }
    try { localStorage.removeItem(PENDING_JOIN); } catch { /* ignore */ }
    supabase.rpc('circle_preview', { p_code: code }).then(({ data, error }) => {
      if (error) setError(errorText(error));
      else setPreview(data[0] || null);
    });
  }, [code, session]);

  if (!session) {
    return <Auth inviteNote="You've been invited to a savings circle on Osusu. Create an account or sign in to see it and join." />;
  }

  async function join() {
    setBusy(true); setError('');
    const { data, error } = await supabase.rpc('join_circle', { p_code: code });
    setBusy(false);
    if (error) setError(errorText(error));
    else navigate(`/c/${data}`, { replace: true });
  }

  return (
    <div className="page">
      <TopBar back="/" title="Join a circle" />
      <ErrorNote text={error} />
      {preview === undefined && !error ? <div className="muted">Loading invite…</div> : null}
      {preview === null ? <div className="card pad">This invite link is not valid. Ask the organizer for a new one.</div> : null}
      {preview ? (
        <div className="card pad stack">
          <h2 className="h2">{preview.name}</h2>
          <div className="muted">Organized by {preview.organizer_name || 'a member'}</div>
          {preview.replacing_name ? (
            <div className="note-warn small">You're invited to take <strong>{preview.replacing_name}</strong>'s place in this circle, including their turn to receive the pot.</div>
          ) : null}
          <ul className="facts">
            <li>Each member pays <strong>{money(preview.amount)}</strong> {FREQ_LABEL[preview.frequency]}</li>
            <li>Each payout is <strong>{money(preview.amount * preview.size)}</strong></li>
            <li>First payment due {formatDate(preview.start_date, true)}</li>
            {preview.replacing_name ? null : <li>{preview.members} of {preview.size} members have joined</li>}
          </ul>
          <p className="small muted">
            Members pay each round's receiver directly (Zelle, Cash App, cash). Osusu shows everyone who has paid
            and who still owes. It never holds your money.
          </p>
          {!preview.replacing_name && (preview.started || preview.members >= preview.size) ? (
            <div className="info">
              {preview.started ? 'This circle has already started.' : 'This circle is full.'} If you're already a member, open it below.
            </div>
          ) : null}
          <button className="btn primary" onClick={join} disabled={busy}>
            {busy ? 'Opening…' : preview.replacing_name ? 'Take this place'
              : preview.started || preview.members >= preview.size ? 'Open circle' : 'Join this circle'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
