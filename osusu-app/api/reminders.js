// Daily reminder job. Vercel Cron calls it once a day (see vercel.json).
// An admin can also run it from the dashboard: ?test=1 sends a test email to the admin,
// ?dry=1 lists what would be sent without sending.
import { planReminders, todayIn } from './_lib/plan.js';
import { isCron, currentUser, missingEnv, rpc, sendAll, sendOne } from './_lib/server.js';

export default async function handler(req, res) {
  const missing = missingEnv();
  if (missing.length) return res.status(500).json({ error: 'Missing settings in Vercel: ' + missing.join(', ') });

  try {
    let admin = null;
    if (!isCron(req)) {
      const user = await currentUser(req);
      if (!user || !(await rpc('server_is_admin', { p_user: user.id }))) {
        return res.status(401).json({ error: 'Not allowed' });
      }
      admin = user;
    }

    if (admin && req.query.test) {
      await sendOne({ kind: 'test', to: { user_id: admin.id, email: admin.email, name: admin.user_metadata?.full_name || '' }, subject: { user_id: admin.id } });
      return res.status(200).json({ ok: true, message: `Test email sent to ${admin.email}` });
    }

    const today = todayIn('America/Chicago');
    const data = await rpc('server_reminder_data', { p_circle: null });
    const planned = planReminders(data, today);
    const result = await sendAll(planned, { dryRun: Boolean(admin && req.query.dry) });
    return res.status(200).json({ ok: true, today, ...result });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: String(err.message || err) });
  }
}
