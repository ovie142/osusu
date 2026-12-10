import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, errorText, loadCircle, notify } from '../lib/supabase.js';
import {
  currentRound, dueDate, formatDate, money, memberStatus, memberIds, paymentFor, withLate, FREQ_LABEL, todayISO,
} from '../lib/rounds.js';
import { TopBar, Avatar, StatusChip, ErrorNote, waLink } from '../components/ui.jsx';
import CircleForm from '../components/CircleForm.jsx';
import ReceiptViewer from '../components/ReceiptViewer.jsx';
import { uploadReceipt, removeReceipt } from '../lib/receipts.js';

export function useCircle(id) {
  const [data, setData] = useState(undefined);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try { setData(await loadCircle(id)); setError(''); }
    catch (e) { setError(errorText(e)); }
  }, [id]);

  useEffect(() => {
    reload();
    // Live updates when anyone pays, joins, adds a note or confirms a payout.
    const ch = supabase.channel(`circle-${id}`);
    for (const table of ['payments', 'circle_members', 'round_notes', 'payouts']) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `circle_id=eq.${id}` }, reload);
    }
    ch.subscribe();
    const onFocus = () => reload();
    window.addEventListener('focus', onFocus);
    return () => { supabase.removeChannel(ch); window.removeEventListener('focus', onFocus); };
  }, [id, reload]);

  return { data, error, reload };
}

export default function Circle({ session }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const me = session.user.id;
  const { data, error, reload } = useCircle(id);
  const [viewRound, setViewRound] = useState(null);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [replacements, setReplacements] = useState([]);
  const [viewing, setViewing] = useState(null);

  const isOrganizer = data?.circle?.organizer_id === me;
  const loadReplacements = useCallback(async () => {
    const { data: rows } = await supabase.rpc('open_replacements', { p_circle: id });
    setReplacements(rows || []);
  }, [id]);
  useEffect(() => { if (isOrganizer) loadReplacements(); }, [isOrganizer, loadReplacements]);

  if (data === undefined) return <div className="page">{error ? <ErrorNote text={error} /> : <div className="muted">Loading…</div>}</div>;
  if (data === null) {
    return (
      <div className="page">
        <TopBar back="/" title="Circle not found" />
        <div className="card pad">You're not a member of this circle, or it no longer exists.</div>
      </div>
    );
  }

  const { circle, members, payments, notes, payouts } = data;
  const meRow = members.find((m) => m.user_id === me);
  const origin = window.location.origin;

  async function act(fn, after) {
    setBusy(true); setActionError('');
    const { error } = await fn();
    setBusy(false);
    if (error) { setActionError(errorText(error)); return false; }
    if (after) after(); else reload();
    return true;
  }

  async function deleteCircle() {
    if (!window.confirm(`Delete "${circle.name}"? This can't be undone.`)) return;
    await act(() => supabase.rpc('delete_circle', { p_circle: id }), () => navigate('/', { replace: true }));
  }

  const organizer = members.find((m) => m.user_id === circle.organizer_id);
  const header = (
    <TopBar back="/" title={circle.name}
      sub={<>
        {money(circle.amount, circle.currency)} {FREQ_LABEL[circle.frequency]} · {circle.size} members
        <br />Organized by {isOrganizer ? 'you' : organizer?.name || 'a member'}
      </>} />
  );

  // ---------------------------------------------------------------- editing (organizer, before start)
  if (editing) {
    return (
      <div className="page">
        <TopBar title="Edit circle" />
        <CircleForm initial={circle} minSize={members.length} submitLabel="Save changes" busyLabel="Saving…"
          onCancel={() => setEditing(false)}
          onSubmit={async (v) => {
            const { error } = await supabase.rpc('update_circle', {
              p_circle: id, p_name: v.name, p_amount: v.amount, p_frequency: v.frequency, p_size: v.size, p_start_date: v.start_date,
            });
            if (error) return errorText(error);
            if (v.currency !== circle.currency) {
              const { error: e2 } = await supabase.rpc('set_circle_currency', { p_circle: id, p_currency: v.currency });
              if (e2) return errorText(e2);
            }
            setEditing(false); reload();
            return null;
          }} />
      </div>
    );
  }

  // ---------------------------------------------------------------- before the circle starts
  if (!circle.started) {
    const link = `${origin}/join/${circle.invite_code}`;
    const full = members.length === circle.size;
    const inviteText = `Join "${circle.name}" on Osusu: ${money(circle.amount, circle.currency)} ${FREQ_LABEL[circle.frequency]}, payout ${money(circle.amount * circle.size, circle.currency)}. ${link}`;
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

        {members.some((m) => !m.pay_handle) ? (
          <div className="note-warn small section">
            {members.filter((m) => !m.pay_handle).map((m) => m.user_id === me ? 'You' : m.name).join(', ')}{' '}
            {members.filter((m) => !m.pay_handle).length === 1 && !members.some((m) => !m.pay_handle && m.user_id === me) ? "hasn't" : "haven't"} added how to get paid.
            Members need this so others know where to send money on their turn.
            {members.some((m) => !m.pay_handle && m.user_id === me) ? <> <Link to="/profile">Add yours</Link>.</> : null}
          </div>
        ) : null}

        {isOrganizer ? (
          <div className="stack section">
            <button className="btn primary" disabled={!full || busy}
              onClick={() => { if (window.confirm('Lock the payout order and start the circle? The order and details cannot change after this.')) act(() => supabase.rpc('start_circle', { p_circle: id })); }}>
              {full ? 'Lock order and start circle' : `Waiting for ${circle.size - members.length} more to join`}
            </button>
            <div className="muted small">Agree on the order with your group first, or use Random draw so everyone can see it was fair.</div>
            <div className="row gap">
              <button className="btn outline grow" onClick={() => setEditing(true)}>Edit circle</button>
              <button className="btn danger grow" disabled={busy} onClick={deleteCircle}>Delete circle</button>
            </div>
          </div>
        ) : (
          <div className="muted small section">The organizer will lock the payout order and start the circle once everyone has joined.</div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- running circle
  const today = todayISO();
  const cur = currentRound(circle.start_date, circle.frequency, circle.size);
  const round = viewRound ?? cur.round;
  const due = dueDate(circle.start_date, circle.frequency, round);
  const receiver = members.find((m) => m.position === round);
  const payout = payouts.find((p) => p.round === round);
  const statuses = members.map((m) => ({ m, s: withLate(memberStatus(m, round, payments), due, today) }));
  const paidCount = statuses.filter((x) => x.s === 'paid' || x.s === 'receiver').length;
  const unpaid = statuses.filter((x) => x.s === 'owes' || x.s === 'late');
  const lateCount = statuses.filter((x) => x.s === 'late').length;
  const pendingCount = statuses.filter((x) => x.s === 'pending').length;
  const canConfirm = isOrganizer || receiver?.user_id === me;
  const myStatus = meRow ? withLate(memberStatus(meRow, round, payments), due, today) : null;
  const myPayment = meRow ? paymentFor(meRow, round, payments) : null;
  const pot = circle.amount * circle.size;
  const notConfirmed = statuses.filter((x) => x.s !== 'paid' && x.s !== 'receiver').length;
  const noteFor = (m) => notes.find((n) => n.round === round && memberIds(m).includes(n.member_id));
  const receivedRounds = new Set(payouts.map((p) => p.round));

  async function reportPayment(method, note, file) {
    setBusy(true); setActionError('');
    let path = null;
    try {
      if (file) path = await uploadReceipt(id, round, me, file);
      const { data: row, error: err } = await supabase.from('payments')
        .insert({ circle_id: id, round, payer_id: me, method, note: note || null, receipt_path: path })
        .select('id').single();
      if (err) { await removeReceipt(path); throw err; }
      notify({ type: 'reported', circle_id: id, payment_id: row.id });
      reload();
    } catch (e) {
      setActionError(errorText(e));
    }
    setBusy(false);
  }

  async function addReceipt(payment, file) {
    if (!file) return;
    setBusy(true); setActionError('');
    try {
      const path = await uploadReceipt(id, payment.round, me, file);
      const { error: err } = await supabase.rpc('attach_receipt', { p_payment: payment.id, p_path: path });
      if (err) { await removeReceipt(path); throw err; }
      if (payment.receipt_path) await removeReceipt(payment.receipt_path);
      reload();
    } catch (e) {
      setActionError(errorText(e));
    }
    setBusy(false);
  }

  async function editNote(m) {
    const existing = noteFor(m)?.note || '';
    const text = window.prompt(
      m.user_id === me ? `Note for round ${round} (e.g. "paying Friday"). Leave empty to remove.` : `Note about ${m.name} for round ${round}. Leave empty to remove.`,
      existing);
    if (text === null) return;
    await act(() => supabase.rpc('set_note', { p_circle: id, p_round: round, p_member: m.user_id, p_note: text }));
  }

  async function replace(m) {
    if (!window.confirm(`Create a link for someone to take ${m.name}'s place? ${m.name} will lose access once the new person joins. Their past payments stay on record.`)) return;
    await act(() => supabase.rpc('create_replacement', { p_circle: id, p_user: m.user_id }), () => { loadReplacements(); reload(); });
  }

  const reminder = `Osusu reminder for "${circle.name}": round ${round} (${money(circle.amount, circle.currency)}) ${due < today ? 'was' : 'is'} due ${formatDate(due)}. ` +
    `Pay ${receiver?.name || 'the receiver'}${receiver?.pay_handle ? ` (${receiver.pay_handle})` : ''}. ` +
    `Still to pay: ${unpaid.map((x) => x.m.name).join(', ')}. Mark it in the app: ${origin}/c/${id}`;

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
          <span>{due < today ? 'Was due' : 'Due'} {formatDate(due)}</span>
        </div>
        <div className="big">{money(paidCount * circle.amount, circle.currency)} <span className="of">of {money(pot, circle.currency)}</span></div>
        <div className="bar light"><div style={{ width: `${(paidCount / circle.size) * 100}%` }} /></div>
        <div className="small">
          {paidCount} paid · {unpaid.length} still owe{lateCount ? ` (${lateCount} late)` : ''}{pendingCount ? ` · ${pendingCount} waiting to confirm` : ''}
        </div>
      </section>

      {receiver ? (
        <div className="card pad stack">
          <div className="row gap">
            <Avatar name={receiver.name} tone="gold" />
            <div className="grow">
              <div className="muted small">{round === cur.round ? 'This round goes to' : `Round ${round} goes to`}</div>
              <div className="strong">{receiver.user_id === me ? 'You' : receiver.name} · {money(pot, circle.currency)}</div>
              <div className="small">{receiver.pay_handle ? `Pay: ${receiver.pay_handle}` : 'No payment details yet'}</div>
            </div>
          </div>
          {payout ? (
            <div className="info small">✓ {receiver.user_id === me ? 'You' : receiver.name} confirmed receiving the pot on {formatDate(payout.received_at, true)}.</div>
          ) : receiver.user_id === me && notConfirmed === 0 ? (
            <button className="btn outline" disabled={busy}
              onClick={() => { if (window.confirm(`Confirm you received the full pot for round ${round}? Everyone in the circle will see this.`)) act(() => supabase.rpc('confirm_received', { p_circle: id, p_round: round })); }}>
              I received the pot
            </button>
          ) : receiver.user_id === me ? (
            <div className="muted small">
              Once all payments are confirmed ({notConfirmed} still to go), you can confirm receiving the pot here.
            </div>
          ) : null}
        </div>
      ) : null}

      {meRow && (myStatus === 'owes' || myStatus === 'late') ? (
        <ReportPayment busy={busy} amount={money(circle.amount, circle.currency)} receiver={receiver?.name} late={myStatus === 'late'}
          onReport={reportPayment} />
      ) : null}
      {myStatus === 'pending' && myPayment ? (
        <div className="card pad stack">
          <div className="row between">
            <div className="small">You reported paying{myPayment.method ? ` by ${myPayment.method}` : ''}. Waiting for {receiver?.name || 'the receiver'} to confirm.</div>
            <button className="linkbtn" disabled={busy}
              onClick={() => act(() => supabase.from('payments').delete().eq('id', myPayment.id), () => { removeReceipt(myPayment.receipt_path); reload(); })}>Undo</button>
          </div>
          <label className={`btn sm outline filebtn ${busy ? 'disabled' : ''}`}>
            {busy ? 'Uploading…' : myPayment.receipt_path ? 'Replace receipt' : 'Add a receipt'}
            <input type="file" accept="image/*,application/pdf" disabled={busy}
              onChange={(e) => { addReceipt(myPayment, e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
      ) : null}

      {isOrganizer && replacements.length ? (
        <section className="card pad stack">
          <h2 className="h2">Replacement links</h2>
          {replacements.map((r) => {
            const who = members.find((m) => m.user_id === r.user_id);
            const link = `${origin}/join/${r.code}`;
            const text = `You're invited to take ${who?.name || 'a member'}'s place in "${circle.name}" on Osusu: ${link}`;
            return (
              <div key={r.code} className="stack">
                <div className="small">For <strong>{who?.name || 'a member'}</strong>'s place (works once):</div>
                <div className="codebox">{link}</div>
                <div className="row gap">
                  <a className="btn sm primary grow" href={waLink(text)} target="_blank" rel="noreferrer">WhatsApp</a>
                  <button className="btn sm outline grow" onClick={() => navigator.clipboard?.writeText(link)}>Copy</button>
                  <button className="btn sm outline" disabled={busy}
                    onClick={() => act(() => supabase.rpc('cancel_replacement', { p_circle: id, p_user: r.user_id }), loadReplacements)}>Cancel</button>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      <div className="row between section">
        <h2 className="h2">Who paid this round</h2>
        <Link to={`/c/${id}/history`} className="small strong">History</Link>
      </div>
      <div className="card list">
        {statuses.map(({ m, s }) => {
          const p = paymentFor(m, round, payments);
          const note = noteFor(m);
          const canNote = isOrganizer || m.user_id === me;
          const canReplace = isOrganizer && m.user_id !== circle.organizer_id && !receivedRounds.has(m.position);
          return (
            <div className="list-row top" key={m.user_id}>
              <Avatar name={m.name} />
              <div className="grow">
                <div className="strong">{m.name}{m.user_id === me ? ' (you)' : ''}</div>
                {p ? <div className="muted small">{p.method || 'Paid'}{p.note ? ` · ${p.note}` : ''} · {formatDate(p.reported_at)}</div> : null}
                {p?.receipt_path ? (
                  <button className="linkbtn tiny receipt-link"
                    onClick={() => setViewing({ path: p.receipt_path, title: `${m.name}'s receipt · round ${round}` })}>
                    View receipt
                  </button>
                ) : null}
                {note ? <div className="note-line small">“{note.note}”</div> : null}
                {canNote || canReplace ? (
                  <div className="row gap-sm small">
                    {canNote && s !== 'receiver' ? <button className="linkbtn tiny" onClick={() => editNote(m)}>{note ? 'Edit note' : 'Add note'}</button> : null}
                    {canReplace ? <button className="linkbtn tiny muted-link" onClick={() => replace(m)}>Replace</button> : null}
                  </div>
                ) : null}
              </div>
              {canConfirm && s === 'pending' && m.user_id !== me ? (
                <button className="btn sm primary" disabled={busy}
                  onClick={() => act(() => supabase.rpc('confirm_payment', { p_payment: p.id }), () => { notify({ type: 'confirmed', circle_id: id, round: p.round }); reload(); })}>Confirm</button>
              ) : canConfirm && (s === 'owes' || s === 'late') && m.user_id !== me ? (
                <div className="stack-xs">
                  <StatusChip status={s} amount={money(circle.amount, circle.currency)} />
                  <button className="btn sm outline" disabled={busy}
                    onClick={() => { if (window.confirm(`Mark ${m.name} as paid for round ${round}?`)) act(() => supabase.rpc('record_payment', { p_circle: id, p_round: round, p_payer: m.user_id }), () => { notify({ type: 'confirmed', circle_id: id, round }); reload(); }); }}>Mark paid</button>
                </div>
              ) : (
                <StatusChip status={s} amount={money(circle.amount, circle.currency)} />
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
        pendingCount ? (
          <div className="note-warn section">
            Waiting for {pendingCount} payment{pendingCount > 1 ? 's' : ''} to be confirmed by {receiver?.user_id === me ? 'you' : receiver?.name || 'the receiver'}.
          </div>
        ) : (
          <div className="info section">Everyone has paid this round.</div>
        )
      )}

      {viewing ? <ReceiptViewer path={viewing.path} title={viewing.title} onClose={() => setViewing(null)} /> : null}

      {isOrganizer && payments.length === 0 ? (
        <button className="linkbtn danger-link" disabled={busy} onClick={deleteCircle}>Delete this circle</button>
      ) : null}
    </div>
  );
}

function ReportPayment({ onReport, busy, amount, receiver, late }) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState('Zelle');
  const [note, setNote] = useState('');
  const [file, setFile] = useState(null);
  if (!open) {
    return <button className="btn primary" onClick={() => setOpen(true)}>{late ? `Your ${amount} is late. I paid it` : `I paid my ${amount}`}</button>;
  }
  return (
    <form className="card pad stack" onSubmit={(e) => { e.preventDefault(); onReport(method, note.trim(), file); }}>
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
      <div className="field">
        <span>Receipt (optional)</span>
        <label className="btn outline filebtn">
          {file ? `✓ ${file.name}` : 'Attach a screenshot or photo'}
          <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </label>
        {file ? <button type="button" className="linkbtn tiny" onClick={() => setFile(null)}>Remove</button> : null}
        <div className="muted small">Only members of this circle can see it. Crop out account numbers and other private details first.</div>
      </div>
      <div className="row gap">
        <button type="button" className="btn outline grow" onClick={() => setOpen(false)}>Cancel</button>
        <button className="btn primary grow" disabled={busy}>{busy ? (file ? 'Uploading…' : 'Saving…') : 'Report payment'}</button>
      </div>
    </form>
  );
}
