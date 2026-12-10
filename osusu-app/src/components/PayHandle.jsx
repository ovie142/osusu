import { useEffect, useState } from 'react';
import { supabase, errorText } from '../lib/supabase.js';
import { currencyInfo } from '../lib/rounds.js';

// Loads the signed-in member's "how to pay me" and lets a screen save it.
export function usePayHandle() {
  const [state, setState] = useState({ loaded: false, handle: '', userId: null });
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: s } = await supabase.auth.getSession();
      const uid = s.session?.user?.id;
      if (!uid) return;
      const { data } = await supabase.from('profiles').select('pay_handle').eq('id', uid).maybeSingle();
      if (alive) setState({ loaded: true, handle: data?.pay_handle || '', userId: uid });
    })();
    return () => { alive = false; };
  }, []);

  async function save(value) {
    const v = value.trim();
    if (!v) return 'Add how members can pay you first.';
    if (!/[a-z]/i.test(v)) return `Add which app this is for, e.g. "Zelle: ${v}".`;
    const { error } = await supabase.from('profiles').update({ pay_handle: v }).eq('id', state.userId);
    if (error) return errorText(error);
    setState((x) => ({ ...x, handle: v }));
    return null;
  }
  return { ...state, missing: state.loaded && !state.handle, save };
}

// The field shown when a member has no payment details yet.
export function PayHandleField({ value, onChange, currency = 'USD' }) {
  return (
    <div className="stack">
      <label className="field">
        <span>How members pay you (needed to join)</span>
        <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={120} required
          placeholder={`e.g. ${currencyInfo(currency).hint}`} />
      </label>
      <div className="muted small">Members see this when it's your turn to receive. You can change it later in your profile.</div>
    </div>
  );
}
