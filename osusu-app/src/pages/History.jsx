import { useParams } from 'react-router-dom';
import { useCircle } from './Circle.jsx';
import {
  currentRound, dueDate, formatDate, money, memberStatus, paymentFor, paidLate, onTimeRecord, todayISO,
} from '../lib/rounds.js';
import { TopBar, ErrorNote } from '../components/ui.jsx';

const CELL = {
  paid: ['cell paid', '✓', 'Paid on time'],
  paidLate: ['cell paidlate', 'L', 'Paid late'],
  pending: ['cell pending', '…', 'Says paid, not confirmed'],
  owes: ['cell owes', '', 'Not paid yet'],
  missed: ['cell missed', '✕', 'Not paid, past due'],
  receiver: ['cell receiver', '★', 'Their turn to receive'],
};

function cellFor(m, r, circle, payments, today) {
  const due = dueDate(circle.start_date, circle.frequency, r);
  const s = memberStatus(m, r, payments);
  if (s === 'paid') return paidLate(paymentFor(m, r, payments), due) ? 'paidLate' : 'paid';
  if (s === 'owes' && due < today) return 'missed';
  return s;
}

export default function History() {
  const { id } = useParams();
  const { data, error } = useCircle(id);

  if (data === undefined) return <div className="page">{error ? <ErrorNote text={error} /> : <div className="muted">Loading…</div>}</div>;
  if (data === null) return <div className="page"><TopBar back="/" title="Circle not found" /></div>;

  const { circle, members, payments, payouts } = data;
  const today = todayISO();
  const cur = currentRound(circle.start_date, circle.frequency, circle.size);
  const lastRound = circle.started ? cur.round : 0;
  const rounds = Array.from({ length: lastRound }, (_, i) => i + 1);

  return (
    <div className="page">
      <TopBar back={`/c/${id}`} title="Payment history" sub={`${circle.name} · visible to all members`} />
      <ErrorNote text={error} />
      {!circle.started ? <div className="card pad muted">The circle hasn't started yet.</div> : null}

      {rounds.length ? (
        <>
          <h2 className="h2 section">Payouts</h2>
          <div className="card list">
            {Array.from({ length: circle.size }, (_, i) => i + 1).map((r) => {
              const rec = members.find((m) => m.position === r);
              const d = dueDate(circle.start_date, circle.frequency, r);
              const got = payouts.find((p) => p.round === r);
              const allPaid = members.every((m) => ['paid', 'receiver'].includes(memberStatus(m, r, payments)));
              let status;
              if (got) status = `Received ✓ ${formatDate(got.received_at)}`;
              else if (d < today) status = allPaid ? `All paid · ${formatDate(d)}` : `Missing payments · ${formatDate(d)}`;
              else if (r === cur.round) status = `Due ${formatDate(d)}`;
              else status = formatDate(d, true);
              return (
                <div className="list-row" key={r}>
                  <div className="pos wide">Round {r}</div>
                  <div className="grow strong">{rec?.name || '—'}</div>
                  <div className={`small ${got ? 'ok-text' : 'muted'}`}>{status}</div>
                </div>
              );
            })}
          </div>

          <h2 className="h2 section">Contributions by round</h2>
          <div className="card grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  {rounds.map((r) => <th scope="col" key={r}>R{r}</th>)}
                  <th scope="col">On time</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const rec = onTimeRecord(m, circle, payments, today);
                  return (
                    <tr key={m.user_id}>
                      <th scope="row">{m.name}</th>
                      {rounds.map((r) => {
                        const [cls, sym, label] = CELL[cellFor(m, r, circle, payments, today)];
                        return <td key={r}><span className={cls} title={label} aria-label={label}>{sym}</span></td>;
                      })}
                      <td className="small">{rec.due ? `${rec.onTime}/${rec.due}` : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="legend small muted">
            <span><span className="cell paid">✓</span> On time</span>
            <span><span className="cell paidlate">L</span> Paid late</span>
            <span><span className="cell pending">…</span> Waiting to confirm</span>
            <span><span className="cell missed">✕</span> Missed</span>
            <span><span className="cell owes" /> Not due yet</span>
            <span><span className="cell receiver">★</span> Their turn</span>
          </div>
          <div className="muted small">Each payout is {money(circle.amount * circle.size, circle.currency)}. "On time" counts payments reported by the due date.</div>
        </>
      ) : null}
    </div>
  );
}
