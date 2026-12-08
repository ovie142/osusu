import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase, errorText, loadCircle } from '../lib/supabase.js';
import { currentRound, dueDate, formatDate, money, memberStatus, FREQ_LABEL } from '../lib/rounds.js';
import { TopBar, Avatar, StatusChip, ErrorNote, waLink } from '../components/ui.jsx';

export function useCircle(id) {
  const [data, setData] = useState(undefined);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try { setData(await loadCircle(id)); setError(''); }
    catch (e) { setError(errorText(e)); }
  }, [id]);

  useEffect(() => {
    reload();
    // Live updates when anyone reports or confirms a payment, or joins.
    const ch = supabase.channel(`circle-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments', filter: `circle_id=eq.${id}` }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'circle_members', filter: `circle_id=eq.${id}` }, reload)
      .subscribe();
    const onFocus = () => reload();
    window.addEventListener('focus', onFocus);
    return () => { supabase.removeChannel(ch); window.removeEventListener('focus', onFocus); };
  }, [id, reload]);

  return { data, error, reload };
}

export default function Circle({ session }) {
  const { id } = useParams();
  const me = session.user.id;
  const { data, error, reload } = useCircle(id);
  const [viewRound, setViewRound] = useState(null);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  if (data === undefined) return <div className="page">{error ? <ErrorNote text={error} /> : <div className="muted">Loading…</div>}</div>;
  if (data === null) {
    return (
      <div className="page">
        <TopBar back="/" title="Circle not found" />
        <div className="card pad">You're not a member of this circle, or it no longer exists.</div>
      </div>
    );
  }

  const { circle, members, payments } = data;
  const isOrganizer = circle.organizer_id === me;
  const meRow = members.find((m) => m.user_id === me);

  async function act(fn) {
    setBusy(true); setActionError('');
    const { error } = await fn();
    setBusy(false);
    if (error) setActionError(errorText(error));
    else reload();
  }

  const header = (
    <TopBar back="/" title={circle.name}
      sub={`${money(circle.amount)} ${FREQ_LABEL[circle.frequency]} · ${circle.size} members`} />
  );

  // ---------------------------------------------------------------- before the circle starts
  if (!circle.started) {
    const link = `${window.location.origin}/join/${circle.invite_code}`;
    const full = members.length === circle.size;
    const inviteText = `Join "${circle.name}" on Osusu: ${money(circle.amount)} ${FREQ_LABEL[circle.frequency]}, payout ${money(circle.amount * circle.size)}. ${link}`;
    return (
      <div className="page">
        {header}
        <ErrorNote text={error || actionError} />
        <section className="card pad stack">
          <h2 className="h2">Invite members</h2>
          <div className="muted small">{members.length} of {circle.size} have joined. Share this link in your WhatsApp group.</div>
          <div className="codebox">{link}</div>
          <div className="row gap">
            <a className="btn primary grow" href={waLink(inviteText)} target="_blank" rel="noreferrer">Share on WhatsApp</a>
            <button className="btn outline grow" onClick={() => navigator.clipboard?.writeText(link)}>Copy link</button>
          </div>
        </section>

        <div className="row between section">
          <h2 className="h2">Payout order</h2>
          {isOrganizer ? (
            <button className="linkbtn" disabled={busy}
              onClick={() => act(() => supabase.rpc('shuffle_order', { p_circle: id }))}>Random draw</button>
          ) : null}
        </div>
        <div className="card list">
          {members.map((m, i) => (
            <div className="list-row" key={m.user_id}>
              <div className="pos">{m.position}</div>
              <Avatar name={m.name} />
              <div className="grow">
                <div className="strong">{m.name}{m.user_id === me ? ' (you)' : ''}</div>
                <div className="muted small">Receives {formatDate(dueDate(circle.start_date, circle.frequency, m.position), true)}</div>
              </div>
              {isOrganizer ? (
                <div className="row">
                  <button className="iconbtn sm" aria-label={`Move ${m.name} earlier`} disabled={busy || i === 0}
                    onClick={() => act(() => supabase.rpc('move_member', { p_circle: id, p_user: m.user_id, p_dir: -1 }))}>↑</button>
                  <button className="iconbtn sm" aria-label={`Move ${m.name} later`} disabled={busy || i === members.length - 1}
                    onClick={() => act(() => supabase.rpc('move_member', { p_circle: id, p_user: m.user_id, p_dir: 1 }))}>↓</button>
                  {m.user_id !== me ? (
                    <button className="iconbtn sm" aria-label={`Remove ${m.name}`} disabled={busy}
                      onClick={() => { if (window.confirm(`Remove ${m.name} from the circle?`)) act(() => supabase.from('circle_members').delete().eq('circle_id', id).eq('user_id', m.user_id)); }}>×</button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>

        {isOrganizer ? (
          <div className="stack section">
            <button className="btn primary" disabled={!full || busy}
              onClick={() => { if (window.confirm('Lock the payout order and start the circle? The order cannot change after this.')) act(() => supabase.rpc('start_circle', { p_circle: id })); }}>
              {full ? 'Lock order and start circle' : `Waiting for ${circle.size - members.length} more to join`}
            </button>
            <div className="muted small">Agree on the order with your group first, or use Random draw so everyone can see it was fair.</div>
          </div>
        ) : (
          <div className="muted small section">The organizer will lock the payout order and start the circle once everyone has joined.</div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- running circle
  const cur = currentRound(circle.start_date, circle.frequency, circle.size);
  const round = viewRound ?? cur.round;
  const due = dueDate(circle.start_date, circle.frequency, round);
  const receiver = members.find((m) => m.position === round);
  const statuses = members.map((m) => ({ m, s: memberStatus(m, round, payments) }));
  const paidCount = statuses.filter((x) => x.s === 'paid' || x.s === 'receiver').length;
  const unpaid = statuses.filter((x) => x.s === 'owes');
  const canConfirm = isOrganizer || receiver?.user_id === me;
  const myStatus = meRow ? memberStatus(meRow, round, payments) : null;
  const myPayment = payments.find((p) => p.round === round && p.payer_id === me);
  const pot = circle.amount * circle.size;

  const reminder = `Osusu reminder for "${circle.name}": round ${round} (${money(circle.amount)}) is due ${formatDate(due)}. ` +
    `Pay ${receiver?.name || 'the receiver'}${receiver?.pay_handle ? ` (${receiver.pay_handle})` : ''}. ` +
    `Still to pay: ${unpaid.map((x) => x.m.name).join(', ')}. Mark it in the app: ${window.location.origin}/c/${id}`;

  return (
    <div className="page">
      {header}
      <ErrorNote text={error || actionError} />

      <section className="hero">
        <div className="row between small dim">
          <div className="row gap-sm">
            <button className="iconbtn sm light" aria-label="Previous round" disabled={round <= 1} onClick={() => setViewRound(round - 1)}>‹</button>
            <span>Round {round}/{circle.size}{round === cur.round && !cur.finished ? ' · now' : ''}</span>
            <button className="iconbtn sm light" aria-label="Next round" disabled={round >= circle.size} onClick={() => setViewRound(round + 1)}>›</button>
          </div>
          <span>Due {formatDate(due)}</span>
        </div>
        <div className="big">{money(paidCount * circle.amount)} <span className="of">of {money(pot)}</span></div>
        <div className="bar light"><div style={{ width: `${(paidCount / circle.size) * 100}%` }} /></div>
        <div className="small">{paidCount} paid · {unpaid.length} still owe{statuses.some((x) => x.s === 'pending') ? ` · ${statuses.filter((x) => x.s === 'pending').length} waiting to confirm` : ''}</div>
      </section>

      {receiver ? (
        <div className="card pad row gap">
          <Avatar name={receiver.name} tone="gold" />
          <div className="grow">
            <div className="muted small">{round === cur.round ? 'This round goes to' : `Round ${round} goes to`}</div>
            <div className="strong">{receiver.user_id === me ? 'You' : receiver.name} · {money(pot)}</div>
            <div className="small">{receiver.pay_handle ? `Pay: ${receiver.pay_handle}` : 'No payment details yet'}</div>
          </div>
        </div>
      ) : null}

      {meRow && myStatus === 'owes' ? (
        <ReportPayment busy={busy} amount={money(circle.amount)} receiver={receiver?.name}
          onReport={(method, note) => act(() => supabase.from('payments').insert({ circle_id: id, round, payer_id: me, method, note: note || null }))} />
      ) : null}
      {myStatus === 'pending' && myPayment ? (
        <div className="card pad row between">
          <div className="small">You reported paying{myPayment.method ? ` by ${myPayment.method}` : ''}. Waiting for {receiver?.name || 'the receiver'} to confirm.</div>
          <button className="linkbtn" disabled={busy}
            onClick={() => act(() => supabase.from('payments').delete().eq('id', myPayment.id))}>Undo</button>
        </div>
      ) : null}

      <div className="row between section">
        <h2 className="h2">Who paid this round</h2>
        <Link to={`/c/${id}/history`} className="small strong">History</Link>
      </div>
      <div className="card list">
        {statuses.map(({ m, s }) => {
          const p = payments.find((x) => x.round === round && x.payer_id === m.user_id);
          return (
            <div className="list-row" key={m.user_id}>
              <Avatar name={m.name} />
              <div className="grow">
                <div className="strong">{m.name}{m.user_id === me ? ' (you)' : ''}</div>
                {p ? <div className="muted small">{p.method || 'Paid'}{p.note ? ` · ${p.note}` : ''} · {formatDate(p.reported_at)}</div> : null}
              </div>
              {canConfirm && s === 'pending' && m.user_id !== me ? (
                <button className="btn sm primary" disabled={busy}
                  onClick={() => act(() => supabase.rpc('confirm_payment', { p_payment: p.id }))}>Confirm</button>
              ) : canConfirm && s === 'owes' && m.user_id !== me ? (
                <button className="btn sm outline" disabled={busy}
                  onClick={() => { if (window.confirm(`Mark ${m.name} as paid for round ${round}?`)) act(() => supabase.rpc('record_payment', { p_circle: id, p_round: round, p_payer: m.user_id })); }}>Mark paid</button>
              ) : (
                <StatusChip status={s} amount={money(circle.amount)} />
              )}
            </div>
          );
        })}
      </div>

      {unpaid.length ? (
        <a className="btn outline section" href={waLink(reminder)} target="_blank" rel="noreferrer">
          Remind {unpaid.length} unpaid on WhatsApp
        </a>
      ) : (
        <div className="info section">Everyone has paid this round.</div>
      )}
    </div>
  );
}

function ReportPayment({ onReport, busy, amount, receiver }) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState('Zelle');
  const [note, setNote] = useState('');
  if (!open) {
    return <button className="btn primary" onClick={() => setOpen(true)}>I paid my {amount}</button>;
  }
  return (
    <form className="card pad stack" onSubmit={(e) => { e.preventDefault(); onReport(method, note.trim()); }}>
      <div className="strong">Tell the circle you paid {receiver || 'the receiver'}</div>
      <div className="pills">
        {['Zelle', 'Cash App', 'Venmo', 'Bank transfer', 'Cash'].map((x) => (
          <button type="button" key={x} className={`pill ${method === x ? 'on' : ''}`} aria-pressed={method === x}
            onClick={() => setMethod(x)}>{x}</button>
        ))}
      </div>
      <label className="field">
        <span>Note (optional)</span>
        <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. confirmation number" />
      </label>
      <div className="row gap">
        <button type="button" className="btn outline grow" onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn primary grow" disabled={busy}>Report payment</button>
      </div>
    </form>
  );
}
