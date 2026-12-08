import { useEffect, useState } from 'react';
import { receiptUrl } from '../lib/receipts.js';
import { errorText } from '../lib/supabase.js';

// Full-screen overlay showing one receipt. Closes on the X button, the backdrop or Escape.
export default function ReceiptViewer({ path, title, onClose }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState('');
  const isPdf = path?.toLowerCase().endsWith('.pdf');

  useEffect(() => {
    let alive = true;
    receiptUrl(path).then((u) => alive && setUrl(u)).catch((e) => alive && setError(errorText(e)));
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { alive = false; window.removeEventListener('keydown', onKey); };
  }, [path, onClose]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <div className="strong">{title}</div>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        {error ? <div className="error">{error}</div> : null}
        {!url && !error ? <div className="muted">Loading receipt…</div> : null}
        {url && !isPdf ? <img className="receipt-img" src={url} alt={title} /> : null}
        {url && isPdf ? (
          <a className="btn primary" href={url} target="_blank" rel="noreferrer">Open PDF receipt</a>
        ) : null}
        {url ? <div className="muted small">Only members of this circle can see this receipt.</div> : null}
      </div>
    </div>
  );
}
