import { useParams } from 'react-router-dom';
import { useCircle } from './Circle.jsx';
import { currentRound, dueDate, formatDate, money, memberStatus } from '../lib/rounds.js';
import { TopBar, ErrorNote } from '../components/ui.jsx';

const CELL = {
  paid: ['cell paid', '✓', 'Paid'],
  pending: ['cell pending', '…', 'Says paid, not confirmed'],
  owes: ['cell owes', '', 'Not paid'],
  receiver: ['cell receiver', '★', 'Received the pot'],
};

export default function History() {
  const { id } = useParams();
  const { data, error } = useCircle(id);

  if (data === undefined) return <div className="page">{error ? <ErrorNote text={error} /> : <div className="muted">Loading…</div>}</div>;
  if (data === null) return <div className="page"><TopBar back="/" title="Circle not found" /></div>;

  const { circle, members, payments } = data;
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
              const allPaid = members.every((m) => ['paid', 'receiver'].includes(memberStatus(m, r, payments)));
              return (
                <div className="list-row" key={r}>
                  <div className="pos wide">Round {r}</div>
                  <div className="grow strong">{rec?.name || '—'}</div>
                  <div className="muted small">
                    {r < cur.round || cur.finished ? (allPaid ? `Complete · ${formatDate(dueDate(circle.start_date, circle.frequency, r))}` : 'Missing payments')
                      : r === cur.round ? `Due ${formatDate(dueDate(circle.start_date, circle.frequency, r))}`
                        : formatDate(dueDate(circle.start_date, circle.frequency, r), true)}
                  </div>
                </div>
              );
            })}
          </div>

          <h2 className="h2 section">Contributions by round</h2>
          <div className="card grid-wrap">
            <table className="grid">
              <thead>
                <tr><th scope="col">Member</th>{rounds.map((r) => <th scope="col" key={r}>R{r}</th>)}</tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.user_id}>
                    <th scope="row">{m.name}</th>
                    {rounds.map((r) => {
                      const [cls, sym, label] = CELL[memberStatus(m, r, payments)];
                      return <td key={r}><span className={cls} title={label} aria-label={label}>{sym}</span></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="legend small muted">
            <span><span className="cell paid">✓</span> Paid</span>
            <span><span className="cell pending">…</span> Waiting to confirm</span>
            <span><span className="cell owes" /> Not paid</span>
            <span><span className="cell receiver">★</span> Received</span>
          </div>
          <div className="muted small">Each payout is {money(circle.amount * circle.size)}.</div>
        </>
      ) : null}
    </div>
  );
}
