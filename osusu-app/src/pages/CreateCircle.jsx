import { useNavigate } from 'react-router-dom';
import { supabase, errorText } from '../lib/supabase.js';
import { TopBar } from '../components/ui.jsx';
import CircleForm from '../components/CircleForm.jsx';
import { useState } from 'react';
import { usePayHandle, PayHandleField } from '../components/PayHandle.jsx';

export default function CreateCircle() {
  const navigate = useNavigate();
  const pay = usePayHandle();
  const [handle, setHandle] = useState('');
  const [currency, setCurrency] = useState('USD');

  async function create(v) {
    if (pay.missing) {
      const msg = await pay.save(handle);
      if (msg) return msg;
    }
    const { data, error } = await supabase.rpc('create_circle', {
      p_name: v.name, p_amount: v.amount, p_frequency: v.frequency, p_size: v.size, p_start_date: v.start_date,
    });
    if (error) return errorText(error);
    if (v.currency !== 'USD') {
      const { error: e2 } = await supabase.rpc('set_circle_currency', { p_circle: data, p_currency: v.currency });
      if (e2) return `Circle created, but the currency could not be set: ${errorText(e2)}. Open the circle and use Edit circle.`;
    }
    navigate(`/c/${data}`, { replace: true });
    return null;
  }

  return (
    <div className="page">
      <TopBar back="/" title="Start a circle" />
      {pay.missing ? (
        <div className="card pad section-tight"><PayHandleField value={handle} onChange={setHandle} currency={currency} /></div>
      ) : null}
      <CircleForm onCurrencyChange={setCurrency} submitLabel="Create and get invite link" busyLabel="Creating…" onSubmit={create} />
      <div className="muted small">You set the payout order after everyone joins. You can edit these details until the circle starts.</div>
    </div>
  );
}
