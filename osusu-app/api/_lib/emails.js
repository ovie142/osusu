// Builds the subject, HTML and plain text of each email.
import { formatDate, money } from '../../src/lib/rounds.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';

function payLine(receiver) {
  if (!receiver) return '';
  return receiver.pay_handle
    ? `Pay ${receiver.name}: ${receiver.pay_handle}`
    : `Pay ${receiver.name} (they haven't added payment details yet; ask in your group).`;
}

// Returns { subject, lines: [paragraphs], button }.
function content(e, appUrl) {
  if (e.kind === 'test') {
    return { subject: 'Osusu test reminder', button: { label: 'Open Osusu', url: appUrl }, lines: [
      `Hi ${first(e.to.name)},`,
      `This is a test email from the Osusu reminder system. If you can read this, reminders are working.`] };
  }
  const c = e.circle;
  const amt = money(c.amount, c.currency);
  const day = formatDate(e.due, true);
  const link = `${appUrl}/c/${c.id}`;
  const name = first(e.to.name);
  const pay = payLine(e.receiver);
  const button = { label: 'Open circle', url: link };
  switch (e.kind) {
    case 'due_soon':
      return { subject: `${c.name}: ${amt} due ${formatDate(e.due)}`, button, lines: [
        `Hi ${name},`,
        `Your ${amt} for round ${e.round} of ${c.name} is due on ${day}.`,
        pay,
        `After you pay, tap "I paid" in Osusu so everyone can see it.`] };
    case 'due_today':
      return { subject: `${c.name}: ${amt} due today`, button, lines: [
        `Hi ${name},`,
        `Your ${amt} for round ${e.round} of ${c.name} is due today.`,
        pay,
        `After you pay, tap "I paid" in Osusu so everyone can see it.`] };
    case 'late_1':
    case 'late_3':
      return { subject: `${c.name}: your ${amt} is late`, button, lines: [
        `Hi ${name},`,
        `Your ${amt} for round ${e.round} of ${c.name} was due on ${day} and hasn't been reported yet.`,
        pay,
        `If you already paid, tap "I paid" in Osusu so the group can see it.`] };
    case 'org_late':
      return { subject: `${c.name}: ${e.late.length} late for round ${e.round}`, button, lines: [
        `Hi ${name},`,
        `These members haven't reported their round ${e.round} payment, due ${day}:`,
        e.late.map((m) => `• ${m.name}`).join('\n'),
        `They've been sent a reminder too.`] };
    case 'reported_org':
    case 'reported_recv':
      return { subject: `${c.name}: ${e.subject.name} reported a payment`, button: { label: 'Confirm payment', url: link }, lines: [
        `Hi ${name},`,
        `${e.subject.name} says they paid ${amt} for round ${e.round}${e.payment?.method ? ` by ${e.payment.method}` : ''}.`,
        `Check that it arrived, then confirm it in Osusu.`] };
    case 'pot_ready':
      return { subject: `${c.name}: your pot is complete`, button, lines: [
        `Hi ${name},`,
        `Every payment for round ${e.round} of ${c.name} is confirmed. Your pot of ${money(c.amount * c.size, c.currency)} should now be complete.`,
        `Once you've checked, tap "I received the pot" in Osusu.`] };
    default:
      throw new Error('Unknown email kind ' + e.kind);
  }
}

export function buildEmail(e, { appUrl, unsubscribeUrl }) {
  const { subject, lines, button } = content(e, appUrl);
  const body = lines.filter(Boolean);
  const text = [...body, `${button.label}: ${button.url}`, `— Osusu\nStop reminder emails: ${unsubscribeUrl}`].join('\n\n');
  const paras = body.map((l) => `<p style="margin:0 0 14px">${esc(l).replace(/\n/g, '<br>')}</p>`).join('');
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f5f5f2;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c2b22">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:14px;border:1px solid #e4e4de">
<tr><td style="padding:22px 24px 6px;font-size:20px;font-weight:700;color:#24563b">Osusu</td></tr>
<tr><td style="padding:10px 24px 8px;font-size:16px;line-height:1.5">${paras}
<p style="margin:20px 0 8px"><a href="${esc(button.url)}" style="background:#24563b;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;display:inline-block;font-weight:600">${esc(button.label)}</a></p>
</td></tr>
<tr><td style="padding:14px 24px 20px;font-size:12px;color:#6b7368;border-top:1px solid #eee">Osusu shows who has paid in your savings circle. It never holds your money.<br>
<a href="${esc(unsubscribeUrl)}" style="color:#6b7368">Stop reminder emails</a></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text };
}
