// Instant alerts, called by the app right after a member reports or confirms a payment.
// The server checks the facts itself, so a member can't use this to send emails they shouldn't.
import { planReported, planPotReady } from './_lib/plan.js';
import { currentUser, missingEnv, rpc, sendAll } from './_lib/server.js';

const UUID = /^[0-9a-f-]{36}$/i;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (missingEnv().length) return res.status(200).json({ ok: false, skipped: 'email not set up' });
  try {
    const user = await currentUser(req);
    if (!user) return res.status(401).json({ error: 'Sign in first' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    if (!UUID.test(body.circle_id || '')) return res.status(400).json({ error: 'circle_id needed' });
    const data = await rpc('server_reminder_data', { p_circle: body.circle_id });

    let planned = [];
    if (body.type === 'reported' && UUID.test(body.payment_id || '')) {
      planned = planReported(data, body.payment_id, user.id);
    } else if (body.type === 'confirmed') {
      planned = planPotReady(data, body.circle_id, Number(body.round), user.id);
    } else {
      return res.status(400).json({ error: 'Unknown alert' });
    }
    const result = await sendAll(planned);
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: String(err.message || err) });
  }
}
