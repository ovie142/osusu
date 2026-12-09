import { useState } from 'react';
import { supabase, errorText } from '../lib/supabase.js';
import { ErrorNote } from '../components/ui.jsx';

export default function Auth({ inviteNote }) {
  const [mode, setMode] = useState('signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(''); setInfo('');
    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { full_name: name.trim() }, emailRedirectTo: window.location.href },
      });
      if (error) setError(errorText(error));
      else if (!data.session) setInfo('Check your email and tap the link to confirm your account, then sign in.');
    } else if (mode === 'signin') {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) setError(errorText(error));
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin + '/profile',
      });
      if (error) setError(errorText(error));
      else setInfo('If that email has an account, a reset link is on its way.');
    }
    setBusy(false);
  }

  return (
    <div className="page narrow">
      <div className="brand">
        <img src="/icon.svg" alt="" width="48" height="48" />
        <div>
          <h1 className="title">Osusu</h1>
          <div className="muted small">Your savings circle, out in the open</div>
        </div>
      </div>

      {inviteNote ? <div className="card pad note">{inviteNote}</div> : null}

      <form className="card pad stack" onSubmit={submit}>
        <h2 className="h2">
          {mode === 'signup' ? 'Create your account' : mode === 'signin' ? 'Sign in' : 'Reset your password'}
        </h2>
        {mode === 'signup' ? (
          <label className="field">
            <span>Your name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80}
              autoComplete="name" placeholder="As your circle knows you" />
          </label>
        ) : null}
        <label className="field">
          <span>Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        {mode !== 'reset' ? (
          <label className="field">
            <span>Password</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
              minLength={6} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} />
          </label>
        ) : null}
        <ErrorNote text={error} />
        {info ? <div className="info" role="status">{info}</div> : null}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : mode === 'signin' ? 'Sign in' : 'Send reset link'}
        </button>
        <div className="row between small">
          {mode === 'signup' ? (
            <button type="button" className="linkbtn" onClick={() => setMode('signin')}>I already have an account</button>
          ) : (
            <button type="button" className="linkbtn" onClick={() => setMode('signup')}>Create an account</button>
          )}
          {mode === 'signin' ? (
            <button type="button" className="linkbtn" onClick={() => setMode('reset')}>Forgot password?</button>
          ) : null}
        </div>
      </form>
      <p className="small muted center-text">
        By creating an account you agree to the <a href="/terms">terms of use and privacy policy</a>.
        Osusu keeps a shared record of payments. It never holds or moves money.
      </p>
    </div>
  );
}
