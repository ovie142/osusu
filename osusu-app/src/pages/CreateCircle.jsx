import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase.js';
import { money, todayISO, dueDate, formatDate } from '../lib/rounds.js';
import { TopBar, ErrorNote } from '../components/ui.jsx';

const FREQS = [['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly']];

export default function CreateCircle() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('200');
  const [size, setSize] = useState('10');
  const [frequency, setFrequency] = useState('monthly');
  const [start, setStart] = useState(todayISO());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const n = parseInt(size, 10);
  const amt = Number(amount);
  const valid = name.trim() && amt > 0 && n >= 2 && n <= 50 && start;

  async function submit(e) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true); setError('');
    const { data, error } = await supabase.rpc('create_circle', {
      p_name: name.trim(), p_amount: amt, p_frequency: frequency, p_size: n, p_start_date: start,
    });
    setBusy(false);
    if (error) setError(errorText(error));
    else navigate(`/c/${data}`, { replace: true });
  }

  return (
    <div className="page">
      <TopBar back="/" title="Start a circle" />
      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>Circle name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="Family Circle" />
        </label>
        <div className="row gap">
          <label className="field grow">
            <span>Each person pays ($)</span>
            <input type="number" inputMode="decimal" min="1" step="0.01" value={amount}
              onChange={(e) => setAmount(e.target.value)} required />
          </label>
          <label className="field grow">
            <span>Members (incl. you)</span>
            <input type="number" inputMode="numeric" min="2" max="50" value={size}
              onChange={(e) => setSize(e.target.value)} required />
          </label>
        </div>
        <fieldset className="field">
          <legend>How often</legend>
          <div className="pills">
            {FREQS.map(([v, label]) => (
              <button type="button" key={v} className={`pill ${frequency === v ? 'on' : ''}`}
                aria-pressed={frequency === v} onClick={() => setFrequency(v)}>{label}</button>
            ))}
          </div>
        </fieldset>
        <label className="field">
          <span>First payment due</span>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
        </label>

        {valid ? (
          <div className="card pad small">
            Each payout is <strong>{money(amt * n)}</strong>. The circle runs {n} rounds, from{' '}
            {formatDate(start, true)} to {formatDate(dueDate(start, frequency, n), true)}.
            You set the payout order after everyone joins.
          </div>
        ) : null}
        <ErrorNote text={error} />
        <button className="btn primary" disabled={!valid || busy}>{busy ? 'Creating…' : 'Create and get invite link'}</button>
      </form>
    </div>
  );
}
