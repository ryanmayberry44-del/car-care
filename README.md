# Car Care

A small installable web app (PWA) that tracks vehicle maintenance and sends Android push reminders.

- **App:** static files hosted on GitHub Pages (`index.html`, `app.js`, …). No build step.
- **Data, sign-in, receipt photos:** Supabase free tier (Postgres with row level security + Storage).
- **Reminders:** `.github/workflows/reminders.yml` runs `scripts/notify.mjs` daily. It works out what is due soon or overdue, and nudges for a mileage update after 21 days, then sends Web Push (VAPID).

## Setup

1. Create a free Supabase project. In **SQL Editor**, run `supabase/schema.sql` and add a VAPID private key row:
   `insert into app_secrets values ('vapid_private_key', '<key>');`
2. Put the project URL and anon/publishable key in `config.js` (both are safe to publish). Generate VAPID keys with `npx web-push generate-vapid-keys` and put the public key in `config.js`.
3. In the GitHub repo: **Settings → Pages → Source: GitHub Actions**, and add the secret `SUPABASE_SERVICE_KEY` (Supabase service role / secret key) under **Settings → Secrets and variables → Actions**.
4. Open the Pages URL in Chrome on Android → menu → **Install app**. Sign up, then **Garage → Push notifications → Turn on**.

Preview without a backend: open the app with `?demo` (data stays in the browser).

## How due dates work

Each item has an interval in miles and/or months (whichever comes first), with an optional different first interval. Until a service is logged, it counts from the item's starting point. After that, it counts from the last logged service. Miles per month come from the last 12 months of odometer readings (1,000 mi/mo is assumed until there are two readings at least two weeks apart). That rate is used to predict the date each mileage will be reached.
