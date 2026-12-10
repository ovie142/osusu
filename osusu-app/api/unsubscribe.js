// "Stop reminder emails" link. Opening the link shows a button (so email scanners that
// open links don't unsubscribe people by accident); the button, or a mail app's
// one-click unsubscribe, sends a POST that turns reminders off.
import { checkUnsubToken, missingEnv, rpc, APP_URL } from './_lib/server.js';

const page = (title, body) => `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Osusu</title></head>
<body style="margin:0;background:#f5f5f2;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c2b22">
<div style="max-width:440px;margin:60px auto;background:#fff;border:1px solid #e4e4de;border-radius:14px;padding:28px">
<div style="font-size:20px;font-weight:700;color:#24563b;margin-bottom:14px">Osusu</div>${body}</div></body></html>`;

export default async function handler(req, res) {
  const u = String(req.query.u || ''), t = String(req.query.t || '');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (missingEnv().length || !checkUnsubToken(u, t)) {
    return res.status(400).send(page('Link not valid', '<p>This link is not valid. You can turn reminders off in your Osusu profile.</p>'));
  }
  if (req.method === 'POST') {
    try {
      await rpc('server_set_reminders', { p_user: u, p_on: false });
    } catch (err) {
      console.error(err);
      return res.status(500).send(page('Something went wrong', '<p>Please try again, or turn reminders off in your Osusu profile.</p>'));
    }
    return res.status(200).send(page('Unsubscribed', `<p>Done. You won't get reminder emails from Osusu any more.</p>
<p>You can turn them back on any time in your <a href="${APP_URL}/profile" style="color:#24563b">profile</a>.</p>`));
  }
  const action = `/api/unsubscribe?u=${encodeURIComponent(u)}&t=${encodeURIComponent(t)}`;
  return res.status(200).send(page('Stop reminders', `<p>Stop getting payment reminder emails from Osusu?</p>
<form method="post" action="${action}"><button style="background:#24563b;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-size:16px;font-weight:600">Stop reminder emails</button></form>`));
}
