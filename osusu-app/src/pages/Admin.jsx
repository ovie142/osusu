import { useCallback, useEffect, useState } from 'react';
import { supabase, errorText } from '../lib/supabase.js';
import {
  currentRound, dueDate, formatDate, money, moneyList, memberStatus, paymentFor, paidLate, FREQ_LABEL, todayISO,
} from '../lib/rounds.js';
import { TopBar, ErrorNote } from '../components/ui.jsx';

const TABS = [['overview', 'Overview'], ['late', 'Late'], ['circles', 'Circles'], ['users', 'Users']];

// Owner-only dashboard. The database refuses every admin_* call from non-admins,
// so this page shows nothing to anyone else even if they open /admin.
export default function Admin({ isAdmin }) {
  const [tab, setTab] = useState('overview');
  const [openCircle, setOpenCircle] = useState(null);

  if (!isAdmin) {
    return (
      <div className="page">
        <TopBar back="/" title="Not available" />
        <div className="card pad muted">This page is only for the Osusu owner.</div>
      </div>
    );
  }

  return (
    <div className="page wide">
      <TopBar back="/" title="Admin" sub="Owner view · handle members' data with care" />
      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`}
            onClick={() => { setTab(k); setOpenCircle(null); }}>{label}</button>
        ))}
      </div>
      {openCircle ? (
        <CircleDetail id={openCircle} onBack={() => setOpenCircle(null)} />
      ) : tab === 'overview' ? (
        <Overview />
      ) : tab === 'late' ? (
        <Late onOpen={setOpenCircle} />
      ) : tab === 'circles' ? (
        <Circles onOpen={setOpenCircle} />
      ) : (
        <Users />
      )}
    </div>
  );
}

function useRpc(name, args) {
  const [data, setData] = useState(undefined);
  const [error, setError] = useState('');
  const key = JSON.stringify(args || {});
  const load = useCallback(async () => {
    const { data: d, error: e } = await supabase.rpc(name, JSON.parse(key));
    if (e) setError(errorText(e)); else { setError(''); setData(d); }
  }, [name, key]);
  useEffect(() => { load(); }, [load]);
  return { data, error, reload: load };
}

function Stat({ label, value, note }) {
  return (
    <div className="card pad stat">
      <div className="muted small">{label}</div>
      <div className="stat-value">{value}</div>
      {note ? <div className="muted small">{note}</div> : null}
    </div>
  );
}

function Overview() {
  const { data, error } = useRpc('admin_overview');
  if (error) return <ErrorNote text={error} />;
  if (!data) return <div className="muted">Loading…</div>;
  return (
    <div className="stack">
      <div className="stat-grid">
        <Stat label="Users" value={data.users} note={`+${data.users_7d} this week`} />
        <Stat label="Circles running" value={data.circles_running} note={`${data.circles_waiting} waiting to start`} />
        <Stat label="Payments reported" value={data.payments} note={`+${data.payments_7d} this week`} />
        <Stat label="Waiting to confirm" value={data.payments_pending} />
        <Stat label="Money confirmed" value={data.money_by_currency ? moneyList(data.money_by_currency) : money(data.money_confirmed)} note="paid between members" />
        <Stat label="Pots received" value={data.pots_received} />
        <Stat label="Receipts uploaded" value={data.receipts} />
        <Stat label="Blocked accounts" value={data.blocked} />
      </div>
      <div className="muted small">Money figures are records of payments members made to each other. Osusu never holds any of it.</div>
      <Health />
      <Reminders />
    </div>
  );
}

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '–');

function Health() {
  const { data, error } = useRpc('admin_health');
  if (error) return <ErrorNote text={/admin_health/.test(error) ? 'Run update-5.sql in Supabase to see these numbers.' : error} />;
  if (!data) return null;
  return (
    <>
      <h3 className="h3 section">Health</h3>
      <div className="stat-grid">
        <Stat label="Activation" value={pct(data.in_circle, data.users)} note={`${data.in_circle} of ${data.users} users are in a circle`} />
        <Stat label="On-time payments" value={pct(data.on_time, data.payments)} note={`${data.on_time} of ${data.payments} reported by the due date`} />
        <Stat label="Circles completed" value={pct(data.fully_paid_out, data.finished)} note={`${data.fully_paid_out} of ${data.finished} finished circles paid out every pot`} />
        <Stat label="Emails sent" value={data.emails} note={`+${data.emails_7d} this week`} />
      </div>
    </>
  );
}

// Calls the reminder job with the admin's own sign-in.
async function callReminders(query) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`/api/reminders?${query}`, { headers: { Authorization: `Bearer ${data.session?.access_token}` } });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = { error: res.status === 404 ? 'Reminder function not found. Upload the update-5 files to GitHub.' : text.slice(0, 200) }; }
  if (!res.ok || body.error) throw new Error(body.error || `Error ${res.status}`);
  return body;
}

function Reminders() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  async function run(query, describe) {
    setBusy(true); setMsg(''); setError('');
    try { setMsg(describe(await callReminders(query))); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  return (
    <>
      <h3 className="h3 section">Reminder emails</h3>
      <div className="muted small">Reminders go out by themselves every morning around 9 AM Central: 2 days before a due date, on the day, and 1 and 3 days late. Organizers get a list of late members.</div>
      <div className="admin-actions">
        <button className="btn outline" disabled={busy} onClick={() => run('test=1', (r) => r.message)}>Send me a test email</button>
        <button className="btn outline" disabled={busy} onClick={() => run('dry=1', (r) => r.planned
          ? `Today (${r.today}) would send ${r.planned} email${r.planned > 1 ? 's' : ''}:\n` + r.preview.map((p) => `• ${p.kind} → ${p.to} (${p.circle}, round ${p.round})`).join('\n')
          : `Nothing to send today (${r.today}).`)}>Preview today's reminders</button>
        <button className="btn primary" disabled={busy} onClick={() => { if (window.confirm("Send today's reminders now? Anything already sent today is skipped.")) run('', (r) => `Sent ${r.sent}, skipped ${r.skipped} already sent${r.failed ? `, ${r.failed} failed: ${r.errors.join('; ')}` : ''}.`); }}>Send today's reminders now</button>
      </div>
      {msg ? <div className="info admin-result" role="status">{msg}</div> : null}
      <ErrorNote text={error} />
    </>
  );
}

function Late({ onOpen }) {
  const { data, error } = useRpc('admin_late');
  if (error) return <ErrorNote text={error} />;
  if (!data) return <div className="muted">Loading…</div>;
  if (!data.length) return <div className="info">No late payments. Every past-due payment is confirmed.</div>;
  return (
    <div className="stack">
      <div className="muted small">{data.length} payment{data.length > 1 ? 's' : ''} past due and not yet confirmed, oldest first.</div>
      <div className="card list">
        {data.map((x) => (
          <div className="list-row top" key={`${x.circle_id}-${x.round}-${x.member_id}`}>
            <div className="grow">
              <div className="strong">{x.member_name}</div>
              <div className="muted small">{x.member_email}</div>
              <button className="linkbtn tiny" onClick={() => onOpen(x.circle_id)}>
                {x.circle_name} · round {x.round}
              </button>
            </div>
            <div className="stack-xs">
              <span className={`chip ${x.status === 'reported' ? 'pending' : 'late'}`}>
                {x.status === 'reported' ? 'Says paid' : `${x.days_late} day${x.days_late === 1 ? '' : 's'} late`}
              </span>
              <span className="muted small">Due {formatDate(String(x.due_date))}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <label className="field">
      <span className="sr-only">Search</span>
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  );
}

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

function Circles({ onOpen }) {
  const [q, setQ] = useState('');
  const search = useDebounced(q);
  const { data, error } = useRpc('admin_circles', { p_search: search });
  return (
    <div className="stack">
      <SearchBox value={q} onChange={setQ} placeholder="Search by circle or organizer name" />
      <ErrorNote text={error} />
      {!data && !error ? <div className="muted">Loading…</div> : null}
      {data && !data.length ? <div className="card pad muted">No circles found.</div> : null}
      <div className="card list">
        {(data || []).map((c) => (
          <button key={c.id} className="list-row rowbtn" onClick={() => onOpen(c.id)}>
            <div className="grow">
              <div className="strong">{c.name}</div>
              <div className="muted small">
                {money(c.amount, c.currency)} {FREQ_LABEL[c.frequency]} · {c.members}/{c.size} members · by {c.organizer_name || 'unknown'}
              </div>
            </div>
            <div className="stack-xs">
              <span className={`chip ${c.started ? 'paid' : 'receiver'}`}>{c.started ? 'Running' : 'Not started'}</span>
              {c.pending ? <span className="muted small">{c.pending} to confirm</span> : null}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

const CELL = {
  paid: ['cell paid', '✓', 'Paid on time'],
  paidLate: ['cell paidlate', 'L', 'Paid late'],
  pending: ['cell pending', '…', 'Says paid, not confirmed'],
  owes: ['cell owes', '', 'Not due yet'],
  missed: ['cell missed', '✕', 'Not paid, past due'],
  receiver: ['cell receiver', '★', 'Their turn'],
};

function CircleDetail({ id, onBack }) {
  const { data, error } = useRpc('admin_circle', { p_circle: id });
  if (error) return <ErrorNote text={error} />;
  if (!data) return <div className="muted">Loading…</div>;
  if (!data.circle) return <div className="card pad">This circle no longer exists. <button className="linkbtn" onClick={onBack}>Back</button></div>;
  const { circle, members, payments, payouts } = data;
  const today = todayISO();
  const cur = currentRound(circle.start_date, circle.frequency, circle.size);
  const rounds = circle.started ? Array.from({ length: cur.round }, (_, i) => i + 1) : [];
  const cellFor = (m, r) => {
    const due = dueDate(circle.start_date, circle.frequency, r);
    const s = memberStatus(m, r, payments);
    if (s === 'paid') return paidLate(paymentFor(m, r, payments), due) ? 'paidLate' : 'paid';
    if (s === 'owes' && due < today) return 'missed';
    return s;
  };
  return (
    <div className="stack">
      <button className="linkbtn" onClick={onBack}>‹ Back</button>
      <section className="card pad stack">
        <h2 className="h2">{circle.name}</h2>
        <div className="muted small">
          {money(circle.amount, circle.currency)} {FREQ_LABEL[circle.frequency]} · {members.length}/{circle.size} members · payout {money(circle.amount * circle.size, circle.currency)}
        </div>
        <div className="muted small">
          {circle.started ? (cur.finished ? 'Finished' : `Round ${cur.round} of ${circle.size}`) : 'Not started'} ·
          first due {formatDate(circle.start_date, true)} · invite code {circle.invite_code}
        </div>
      </section>

      <h3 className="h3">Members</h3>
      <div className="card list">
        {members.map((m) => {
          const got = payouts.find((p) => p.round === m.position);
          return (
            <div className="list-row" key={m.user_id}>
              <div className="pos">{m.position}</div>
              <div className="grow">
                <div className="strong">
                  {m.name}{m.user_id === circle.organizer_id ? ' · organizer' : ''}{m.blocked ? ' · blocked' : ''}
                </div>
                <div className="muted small">{m.email}{m.pay_handle ? ` · ${m.pay_handle}` : ''}</div>
              </div>
              <div className="muted small">
                {got ? `Received ${formatDate(got.received_at)}` : `Receives ${formatDate(dueDate(circle.start_date, circle.frequency, m.position))}`}
              </div>
            </div>
          );
        })}
      </div>

      {rounds.length ? (
        <>
          <h3 className="h3">Payments by round</h3>
          <div className="card grid-wrap">
            <table className="grid">
              <thead><tr><th scope="col">Member</th>{rounds.map((r) => <th scope="col" key={r}>R{r}</th>)}</tr></thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.user_id}>
                    <th scope="row">{m.name}</th>
                    {rounds.map((r) => {
                      const [cls, sym, label] = CELL[cellFor(m, r)];
                      return <td key={r}><span className={cls} title={label} aria-label={label}>{sym}</span></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Users() {
  const [q, setQ] = useState('');
  const search = useDebounced(q);
  const { data, error, reload } = useRpc('admin_users', { p_search: search });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  async function setBlock(u, blocked) {
    let reason = null;
    if (blocked) {
      reason = window.prompt(`Block ${u.full_name || u.email}? They won't be able to start or join circles or report payments.\n\nReason (they will see this):`, '');
      if (reason === null) return;
    } else if (!window.confirm(`Unblock ${u.full_name || u.email}?`)) return;
    setBusy(true); setActionError('');
    const { error: e } = await supabase.rpc('admin_set_block', { p_user: u.id, p_blocked: blocked, p_reason: reason });
    setBusy(false);
    if (e) setActionError(errorText(e)); else reload();
  }

  return (
    <div className="stack">
      <SearchBox value={q} onChange={setQ} placeholder="Search by name or email" />
      <ErrorNote text={error || actionError} />
      {!data && !error ? <div className="muted">Loading…</div> : null}
      {data && !data.length ? <div className="card pad muted">No users found.</div> : null}
      <div className="card list">
        {(data || []).map((u) => (
          <div className="list-row top" key={u.id}>
            <div className="grow">
              <div className="strong">{u.full_name || '(no name)'}{u.is_admin ? ' · admin' : ''}</div>
              <div className="muted small">{u.email}</div>
              <div className="muted small">
                Joined {formatDate(u.created_at, true)} · {u.circles} circle{u.circles === 1 ? '' : 's'} · {u.payments} payment{u.payments === 1 ? '' : 's'}
                {u.last_sign_in_at ? ` · last seen ${formatDate(u.last_sign_in_at)}` : ''}
              </div>
              {u.blocked ? <div className="note-line small">Blocked{u.block_reason ? `: ${u.block_reason}` : ''}</div> : null}
            </div>
            {u.is_admin ? null : u.blocked ? (
              <button className="btn sm outline" disabled={busy} onClick={() => setBlock(u, false)}>Unblock</button>
            ) : (
              <button className="btn sm danger" disabled={busy} onClick={() => setBlock(u, true)}>Block</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
