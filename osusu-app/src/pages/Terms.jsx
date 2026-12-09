import { useNavigate } from 'react-router-dom';
import { TopBar } from '../components/ui.jsx';

// Plain-language terms of use and privacy policy.
// Replace CONTACT_EMAIL before inviting people outside your test group.
const CONTACT_EMAIL = 'osusu.help@gmail.com';
const UPDATED = 'December 8, 2026';

export default function Terms() {
  const navigate = useNavigate();
  return (
    <div className="page legal">
      <TopBar title="Terms and privacy" sub={`Last updated ${UPDATED}`} />
      <button className="linkbtn" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}>‹ Back</button>

      <section className="card pad stack">
        <h2 className="h2">The short version</h2>
        <ul className="facts">
          <li>Osusu is a record-keeping tool for savings circles. It shows who has paid, who still owes and whose turn it is.</li>
          <li><strong>Osusu never holds, moves or guarantees money.</strong> Members pay each other directly, outside the app.</li>
          <li>Only members of a circle can see that circle's details, payments, notes and receipts.</li>
          <li>We don't sell your information.</li>
        </ul>
      </section>

      <section className="stack">
        <h2 className="h2">Terms of use</h2>
        <h3 className="h3">1. What Osusu is</h3>
        <p>Osusu helps a group run a rotating savings circle (also called esusu, ajo or susu). Each member pays a set amount on a schedule, and each round one member receives the pot. Osusu keeps a shared record of this so everyone in the circle sees the same information.</p>
        <h3 className="h3">2. Osusu is not a bank</h3>
        <p>Osusu does not collect, hold, transfer or invest money, and it is not a bank, lender, money transmitter or financial adviser. All payments happen directly between members through services such as Zelle, Cash App, bank transfer or cash. Osusu does not guarantee that any member will pay, and it is not responsible for money lost if a member does not pay or leaves a circle.</p>
        <h3 className="h3">3. Circles are agreements between members</h3>
        <p>A circle is a private arrangement between its members. The organizer and members are responsible for agreeing on the amount, schedule, payout order and what happens if someone pays late or not at all. Only join circles with people you trust.</p>
        <h3 className="h3">4. Your account</h3>
        <p>Use your real name and accurate payment details so members can recognize and pay you. Keep your password private. You are responsible for what is reported from your account, including payments you mark as made or confirm as received.</p>
        <h3 className="h3">5. Honest use</h3>
        <p>Don't report payments you didn't make, upload fake receipts, impersonate someone or use Osusu for anything illegal. We may suspend accounts that do.</p>
        <h3 className="h3">6. No warranty</h3>
        <p>Osusu is provided as it is, while it is being developed. We work to keep it available and accurate, but we can't promise it will always be available or free of errors. Keep your own records of important payments.</p>
        <h3 className="h3">7. Changes</h3>
        <p>We may update these terms as Osusu grows. If the changes are important, we will tell you in the app.</p>
      </section>

      <section className="stack">
        <h2 className="h2">Privacy policy</h2>
        <h3 className="h3">What we collect</h3>
        <ul className="facts">
          <li>Your name, email address and the payment details you choose to add (for example "Zelle: …").</li>
          <li>The circles you create or join, and your payment reports, confirmations, notes and payout confirmations.</li>
          <li>Receipt images or PDFs you choose to upload.</li>
          <li>Basic technical information needed to run the service, such as sign-in times.</li>
        </ul>
        <h3 className="h3">Who can see it</h3>
        <ul className="facts">
          <li><strong>Members of your circle</strong> can see your name, payment details, payment status, notes and receipts for that circle.</li>
          <li><strong>People outside your circle</strong> cannot see any of it.</li>
          <li><strong>The Osusu owner</strong> can access stored data to run the service, help with problems and prevent misuse.</li>
          <li><strong>Service providers:</strong> Osusu is hosted on Vercel and stores data with Supabase. They process data only to run the service.</li>
        </ul>
        <h3 className="h3">Receipts</h3>
        <p>Receipts are stored privately and can only be opened by members of the same circle, through links that expire. Before uploading, crop out account numbers and other private details.</p>
        <h3 className="h3">What we don't do</h3>
        <p>We don't sell your personal information or share it for advertising. We don't store full bank or card numbers.</p>
        <h3 className="h3">Deleting your data</h3>
        <p>You can ask us to delete your account at any time. Payment records in circles you belonged to may be kept so other members' records stay complete, but your name can be removed from them.</p>
        <h3 className="h3">Contact</h3>
        <p>Questions or deletion requests: <strong>{CONTACT_EMAIL}</strong></p>
      </section>
    </div>
  );
}
