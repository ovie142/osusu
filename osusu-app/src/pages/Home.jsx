import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase.js';
import { currentRound, dueDate, formatDate, money, moneyList, memberStatus, withLate, FREQ_LABEL, todayISO } from '../lib/rounds.js';
import { StatusChip, ErrorNote } from '../components/ui.jsx';
import InstallHint from '../components/InstallHint.jsx';

export default function Home({ session, isAdmin }) {
  const me = session.user.id;
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const mine = await supabase.from('circle_members').select('circle_id').eq('user_id', me);
        if (mine.error) throw mine.error;
        const ids = mine.data.map((x) => x.circle_id);
        if (!ids.length) { if (alive) setRows([]); return; }
        const [c, m, p, o] = await Promise.all([
          supabase.from('circles').select('*').in('id', ids).order('created_at', { ascending: false }),
          supabase.from('circle_members').select('circle_id, user_id, position, previous_user_ids').in('circle_id', ids),
          supabase.from('payments').select('circle_id, round, payer_id, status').in('circle_id', ids),
          supabase.from('payouts').select('circle_id, round').in('circle_id', ids),
        ]);
        const err = c.error || m.error || p.error || o.error;
        if (err) throw err;
        const out = c.data.map((circle) => {
          const members = m.data.filter((x) => x.circle_id === circle.id);
          const pays = p.data.filter((x) => x.circle_id === circle.id);
          const meRow = members.find((x) => x.user_id === me);
          const cur = currentRound(circle.start_date, circle.frequency, circle.size);
          const myStatus = circle.started && meRow && !cur.finished
            ? withLate(memberStatus(meRow, cur.round, pays), dueDate(circle.start_date, circle.frequency, cur.round))
            : null;
          const paidCount = circle.started
            ? members.filter((x) => ['paid', 'receiver'].includes(memberStatus(x, cur.round, pays))).length
            : 0;
          return {
            circle, members: members.length, cur, myStatus, paidCount,
            // a payout already received no longer counts as "next"
            myPayout: meRow && !o.data.some((x) => x.circle_id === circle.id && x.round === meRow.position)
              ? dueDate(circle.start_date, circle.frequency, meRow.position) : null,
          };
        });
        if (alive) setRows(out);
      } catch (e) {
        if (alive) setError(errorText(e));
      }
    })();
    return () => { alive = false; };
  }, [me]);

  // Owed amounts are kept per currency: naira and dollars can't be added together.
  const owed = (rows || []).filter((r) => r.myStatus === 'owes' || r.myStatus === 'late').reduce((t, r) => {
    const k = r.circle.currency || 'USD';
    return { ...t, [k]: (t[k] || 0) + Number(r.circle.amount) };
  }, {});
  const today = todayISO();
  const nextPayout = (rows || []).map((r) => r.myPayout).filter(Boolean).sort()[0];

  return (
    <div className="page">
      <header className="topbar">
        <div className="topbar-text">
          <div className="muted small">Welcome back</div>
          <h1 className="title">My circles</h1>
        </div>
        {isAdmin ? <Link to="/admin" className="btn sm outline">Admin</Link> : null}
        <Link to="/profile" className="iconbtn round" aria-label="Your profile">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></svg>
        </Link>
      </header>

      <ErrorNote text={error} />

      <section className="hero">
        <div className="small dim">You owe right now</div>
        <div className="big">{moneyList(owed)}</div>
        <div className="row gap">
          <div className="tile">
            <div className="small dim">Active circles</div>
            <div className="strong">{rows ? rows.filter((r) => !r.cur.finished).length : '–'}</div>
          </div>
          <div className="tile">
            <div className="small dim">Your next payout</div>
            <div className="strong">{nextPayout ? formatDate(nextPayout, true) : '–'}</div>
          </div>
        </div>
      </section>

      <InstallHint />

      <h2 className="h2 section">Your circles</h2>
      {rows === null && !error ? <div className="muted">Loading…</div> : null}
      {rows && rows.length === 0 ? (
        <div className="card pad muted">
          You're not in any circles yet. Start one, or open an invite link someone sent you.
        </div>
      ) : null}
      <div className="stack">
        {(rows || []).map(({ circle, members, cur, myStatus, paidCount }) => (
          <Link key={circle.id} to={`/c/${circle.id}`} className="card pad circle-card">
            <div className="row between">
              <div className="strong">{circle.name}</div>
              <div className="muted small">
                {!circle.started ? 'Not started' : cur.finished ? 'Finished' : `Round ${cur.round} of ${circle.size}`}
              </div>
            </div>
            <div className="muted small">
              {money(circle.amount, circle.currency)} {FREQ_LABEL[circle.frequency]} · payout {money(circle.amount * circle.size, circle.currency)}
            </div>
            {circle.started ? (
              <>
                <div className="bar"><div style={{ width: `${(paidCount / circle.size) * 100}%` }} /></div>
                <div className="row between">
                  <div className="muted small">{paidCount} of {circle.size} paid this round</div>
                  {myStatus ? <StatusChip status={myStatus} amount={money(circle.amount, circle.currency)} /> : null}
                </div>
              </>
            ) : (
              <div className="muted small">{members} of {circle.size} members joined</div>
            )}
          </Link>
        ))}
      </div>

      <Link to="/new" className="btn dashed">+ Start a new circle</Link>
    </div>
  );
}
