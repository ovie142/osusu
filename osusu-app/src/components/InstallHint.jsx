import { useEffect, useState } from 'react';

const KEY = 'osusu.installHintDismissed';

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

// A card on the home screen that helps people add Osusu to their phone like an app.
export default function InstallHint() {
  const [prompt, setPrompt] = useState(null);
  const [hidden, setHidden] = useState(() => {
    try { return isStandalone() || localStorage.getItem(KEY) === '1'; } catch { return isStandalone(); }
  });

  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setPrompt(e); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  if (hidden) return null;

  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/i.test(ua);
  const android = /Android/i.test(ua);

  function dismiss() {
    setHidden(true);
    try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked */ }
  }

  async function install() {
    prompt.prompt();
    await prompt.userChoice.catch(() => null);
    setPrompt(null);
    dismiss();
  }

  return (
    <section className="card pad install-hint">
      <div className="row between">
        <div className="strong">Put Osusu on your home screen</div>
        <button className="iconbtn sm" aria-label="Hide this tip" onClick={dismiss}>✕</button>
      </div>
      {prompt ? (
        <>
          <div className="small muted">Open it like an app, with no app store needed.</div>
          <button className="btn sm primary" onClick={install}>Install Osusu</button>
        </>
      ) : ios ? (
        <div className="small muted">
          In Safari, tap the <strong>Share</strong> button (square with an arrow), then <strong>Add to Home Screen</strong>.
        </div>
      ) : android ? (
        <div className="small muted">
          In Chrome, tap the <strong>⋮</strong> menu, then <strong>Add to Home screen</strong> or <strong>Install app</strong>.
        </div>
      ) : (
        <div className="small muted">
          Open this page on your phone, then use your browser's <strong>Add to Home Screen</strong> option.
        </div>
      )}
    </section>
  );
}
