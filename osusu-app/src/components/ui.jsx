import { Link } from 'react-router-dom';
import { initials } from '../lib/rounds.js';

export function TopBar({ back, title, sub, right }) {
  return (
    <header className="topbar">
      {back ? (
        <Link to={back} className="iconbtn" aria-label="Back">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
        </Link>
      ) : null}
      <div className="topbar-text">
        <h1 className="title">{title}</h1>
        {sub ? <div className="muted small">{sub}</div> : null}
      </div>
      {right || null}
    </header>
  );
}

export function Avatar({ name, tone = 'green' }) {
  return <div className={`avatar ${tone}`} aria-hidden="true">{initials(name)}</div>;
}

const CHIP = {
  paid: ['chip paid', 'Paid'],
  pending: ['chip pending', 'Says paid'],
  owes: ['chip owes', 'Owes'],
  late: ['chip late', 'Late'],
  receiver: ['chip receiver', 'Receives'],
};

export function StatusChip({ status, amount }) {
  const [cls, label] = CHIP[status];
  const text = status === 'owes' && amount ? `Owes ${amount}` : status === 'late' && amount ? `Late · ${amount}` : label;
  return <span className={cls}>{text}</span>;
}

export function ErrorNote({ text }) {
  return text ? <div className="error" role="alert">{text}</div> : null;
}

export function waLink(text) {
  return 'https://wa.me/?text=' + encodeURIComponent(text);
}
