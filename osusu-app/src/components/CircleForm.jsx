import { useState } from 'react';
import { money, dueDate, formatDate, todayISO, CURRENCIES, currencyInfo } from '../lib/rounds.js';
import { ErrorNote } from './ui.jsx';

const FREQS = [['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly']];

// Shared by "Start a circle" and "Edit circle".
export default function CircleForm({ initial, submitLabel, busyLabel, onSubmit, onCancel, onCurrencyChange, minSize = 2 }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [amount, setAmount] = useState(String(initial?.amount ?? '200'));
  const [size, setSize] = useState(String(initial?.size ?? '10'));
  const [frequency, setFrequency] = useState(initial?.frequency ?? 'monthly');
  const [start, setStart] = useState(initial?.start_date ?? todayISO());
  const [currency, setCurrency] = useState(initial?.currency ?? 'USD');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const n = parseInt(size, 10);
  const amt = Number(amount);
  const valid = name.trim() && amt > 0 && n >= Math.max(2, minSize) && n <= 50 && start;
  const startsSoon = start && start <= todayISO();

  async function submit(e) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true); setError('');
    const err = await onSubmit({ name: name.trim(), amount: amt, size: n, frequency, start_date: start, currency });
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        <span>Circle name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="Family Circle" />
      </label>
      <label className="field">
        <span>Currency</span>
        <select value={currency} onChange={(e) => { setCurrency(e.target.value); onCurrencyChange?.(e.target.value); }}>
          {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.symbol.trim()} · {c.name} ({c.code})</option>)}
        </select>
      </label>
      <div className="row gap">
        <label className="field grow">
          <span>Each person pays ({currencyInfo(currency).symbol.trim()})</span>
          <input type="number" inputMode="decimal" min="1" step="0.01" value={amount}
            onChange={(e) => setAmount(e.target.value)} required />
        </label>
        <label className="field grow">
          <span>Members (incl. you)</span>
          <input type="number" inputMode="numeric" min={Math.max(2, minSize)} max="50" value={size}
            onChange={(e) => setSize(e.target.value)} required />
        </label>
      </div>
      {minSize > 2 ? <div className="muted small">{minSize} people have joined, so the circle needs at least {minSize} places.</div> : null}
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
      {startsSoon ? (
        <div className="note-warn small">The first payment is due today or earlier. Pick a date that gives everyone time to join.</div>
      ) : null}

      {valid ? (
        <div className="card pad small">
          Each payout is <strong>{money(amt * n, currency)}</strong>. The circle runs {n} rounds, from{' '}
          {formatDate(start, true)} to {formatDate(dueDate(start, frequency, n), true)}.
        </div>
      ) : null}
      <ErrorNote text={error} />
      <div className="row gap">
        {onCancel ? <button type="button" className="btn outline grow" onClick={onCancel}>Cancel</button> : null}
        <button className="btn primary grow" disabled={!valid || busy}>{busy ? busyLabel : submitLabel}</button>
      </div>
    </form>
  );
}
