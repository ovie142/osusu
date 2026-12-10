# Osusu

Osusu runs a savings circle in the open. Every member can see who has paid, who still owes, and whose turn is next.

Members still pay each round's receiver directly, by Zelle, Cash App, Venmo, bank transfer or cash. The app tracks those payments but never holds or moves money.

## What it does

- **Accounts:** people sign up with their name, email and password.
- **Start a circle:** set the amount, how often people pay, how many members, and the first due date.
- **Invite link:** share it in WhatsApp. People tap it, sign up and join.
- **Payout order:** the organizer arranges it by hand or does a random draw, then locks it and starts the circle.
- **Circle dashboard:** shows the pot so far, who receives this round and how to pay them, plus every member's status (Paid, Says paid, Owes, Receives).
- **"I paid":** a member reports a payment, and the receiver or organizer confirms it. Nobody can mark their own payment as confirmed.
- **Receipts:** members can attach a screenshot or photo of their payment. Only members of that circle can view it, through a private link that expires.
- **"Mark paid":** the receiver or organizer records a cash payment directly.
- **WhatsApp reminder:** a button that opens WhatsApp with a message listing who still owes.
- **History:** a record of every payout, a grid of everyone's payments by round (on time, late, missed), and each member's on-time record.
- **Late payments:** anyone unpaid after the due date shows as **Late**. Members can add a note ("paying Friday"), and the organizer can note on anyone.
- **"I received the pot":** the receiver confirms they got the payout, so everyone sees it was paid out.
- **Edit or delete a circle:** the organizer can change details until the circle starts, and delete a circle with no payments.
- **Replace a member:** the organizer creates a one-time link for a new person to take someone's place. The old member's past payments stay on record.
- **Terms and privacy page:** at `/terms`, linked from sign-up and the profile page. Put your contact email in `src/pages/Terms.jsx`.
- **Home-screen install:** a tip on the home screen shows how to add Osusu to a phone like an app.
- **Admin dashboard** (owner only, at `/admin`): overview numbers, late payments, every circle with its payment grid, every user, and blocking. Make yourself an admin with the line at the end of `update-4.sql`.
- **Currencies** (update 6): each circle picks its currency (USD, NGN, GHS, GBP, EUR, CAD, KES, XAF, XOF, ZAR) before it starts; amounts, invites, WhatsApp text and emails use it, and admin totals are kept per currency. Osusu never converts money.
- **Reminder emails** (update 5): every morning around 9 AM Central, members who haven't reported a payment get an email 2 days before, on the due date, and 1 and 3 days late; organizers get a list of late members. Organizers and receivers get an email when a payment is reported, and receivers when their pot is complete. Members can turn emails off in Profile or with the link in each email. Joining or creating a circle needs payment details.
- **Live updates:** the dashboard refreshes when someone pays.

## Setup: about 30 minutes, all free

You need three free accounts: **Supabase** (database and sign-in), **GitHub** (stores the code) and **Vercel** (hosts the website).

### 1. Create the database (Supabase)

1. Go to https://supabase.com and sign up.
2. Click **New project**. Name it `osusu`, choose a strong database password (save it somewhere), pick the region closest to you (for example East US), and create the project.
3. When the project is ready, open **SQL Editor** in the left menu, then **New query**.
4. Open `supabase/schema.sql` from this folder, copy all of it, paste it in, and click **Run**. You should see "Success".
   Then do the same with `supabase/update-1.sql`, `supabase/update-2.sql`, `supabase/update-3.sql`, `supabase/update-4.sql`, `supabase/update-5.sql` and `supabase/update-6.sql`, in that order, each in a new query.
5. Go to **Project Settings → API** (or **Data API**). Copy two values:
   - **Project URL**, for example `https://abcd1234.supabase.co`
   - the **anon / public** key (a long string)

### 2. Put the code on GitHub

1. Sign up at https://github.com.
2. Click **+ → New repository**. Name it `osusu`, leave it Private, and click **Create repository**.
3. On the new page, click **uploading an existing file**.
4. Unzip `osusu-app.zip` on your computer. Drag **everything inside** the `osusu-app` folder onto the page, including the `src`, `public` and `supabase` folders.
5. Click **Commit changes**.

### 3. Put the website live (Vercel)

1. Go to https://vercel.com and choose **Continue with GitHub**.
2. Click **Add New → Project**, find `osusu`, and click **Import**.
3. Vercel detects **Vite** automatically. Open **Environment Variables** and add both of these:
   - `VITE_SUPABASE_URL` = your Project URL from step 1
   - `VITE_SUPABASE_ANON_KEY` = your anon key from step 1
4. Click **Deploy**. After about a minute you get a live address like `https://osusu-xyz.vercel.app`.

### 4. Connect sign-in to your website (Supabase)

1. In Supabase, go to **Authentication → URL Configuration**.
2. Set **Site URL** to your Vercel address.
3. Under **Redirect URLs**, add your Vercel address followed by `/**`, for example `https://osusu-xyz.vercel.app/**`.
4. Optional, for an easier first test: go to **Authentication → Sign In / Providers → Email** and turn off **Confirm email**. People can then sign up without waiting for an email. Turn it back on before a wider launch.

### 5. Test it

1. Open your Vercel address on your phone and create an account.
2. Open your profile (top right) and fill in **How members pay you**, for example `Zelle: 325-555-0100`.
3. Start a circle and share the invite link in WhatsApp.
4. Once everyone has joined, set the payout order and tap **Lock order and start circle**.

## Before a wider launch

- **Email limits:** Supabase's built-in email sender is for testing and only sends a few emails an hour. Before inviting many people, connect your own email sender under **Project Settings → Authentication → SMTP Settings**. Services such as Resend or SendGrid have free tiers.
- **Free plan pauses:** Supabase free projects can pause after about a week with no activity. Steady use keeps a project active, and the paid plan never pauses.
- **Your own domain:** in Vercel, go to **Project → Settings → Domains** to add one such as `osusu.app`.
- **Updates:** when you upload changed files to GitHub, Vercel redeploys automatically.

## Run it on your own computer (optional)

```bash
npm install
cp .env.example .env    # then put your two Supabase values in .env
npm run dev             # opens at http://localhost:5173
npm test                # checks the due-date math
```

## How the data is protected

The database rules in `supabase/schema.sql` enforce these limits, so a modified app can't get around them:

- Only members of a circle can see it, its members, or its payments.
- Members can only report their own payments, and only as "reported".
- Only that round's receiver or the organizer can confirm a payment or mark someone paid.
- Only the organizer can change the payout order, and only before the circle starts.
- A circle can't take more members than its size or new members once it starts.

## Reminder emails: Vercel settings

The `api/` folder holds three small server functions (daily reminders, instant alerts, unsubscribe). They need these
Environment Variables in Vercel (Settings -> Environment Variables, type **Secret**, Production):

| Name | Value |
|---|---|
| `SUPABASE_SECRET_KEY` | Supabase -> Project Settings -> API Keys -> secret key (`sb_secret_...`). Server only: never in the app or GitHub. |
| `RESEND_API_KEY` | A Resend API key with Sending access to osusumadam.com |
| `CRON_SECRET` | Any long random text. Vercel uses it to call the daily job; it also signs unsubscribe links. |

`VITE_SUPABASE_URL` (already set) is reused as the Supabase address. The daily schedule is in `vercel.json`
(`0 15 * * *` = 15:00 UTC, about 9 AM Central). Test from Admin -> Overview -> Reminder emails.
