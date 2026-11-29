# Car Care

A small installable web app (PWA) that tracks vehicle maintenance and sends Android push reminders.

- **App:** static files hosted on GitHub Pages (`index.html`, `app.js`, …). No build step.
- **Data, sign-in, receipt photos:** Supabase free tier (Postgres with row level security + Storage).
- **Reminders:** `.github/workflows/reminders.yml` runs `scripts/notify.mjs` daily. It works out what is due soon or overdue, and nudges for a mileage update after 21 days, then sends Web Push (VAPID).

## Setup

1. Create a free Supabase project and run `supabase/schema.sql` in **SQL Editor**.
2. Put the project URL and publishable key in `config.js` (both are safe to publish), and set **Auth → URL Configuration → Site URL** to the app's URL.
3. In the GitHub repo: **Settings → Pages → Deploy from branch `main` / root**, and add the Actions secret `SUPABASE_SERVICE_KEY` (Supabase secret key). The first run of **Daily reminders** creates the push (VAPID) keys and stores them in the database.
4. Sign-in: in **Auth → Sign In / Providers → Email**, turn off **Confirm email** (people can then sign up with just a username; it is stored as `name@car-care.invalid`, and no email is sent). For Google, create a free **Web application** OAuth client in Google Cloud (Google Auth Platform) with the app's origin as an authorized JavaScript origin, publish the app on the **Audience** page, add the client ID under **Auth → Providers → Google → Client IDs** (no secret needed), and put it in `config.js` as `GOOGLE_CLIENT_ID`. Leave it empty to hide the Google button. Forgotten username passwords are reset by the owner in **Auth → Users**.
5. Open the app in Chrome on Android → menu → **Install app**. Create an account, then **Garage → Push notifications → Turn on**.

Preview without a backend: open the app with `?demo` (data stays in the browser).

## How due dates work

Each item has an interval in miles and/or months (whichever comes first), with an optional different first interval. Until a service is logged, it counts from the item's starting point. After that, it counts from the last logged service. Miles per month come from the last 12 months of odometer readings (1,000 mi/mo is assumed until there are two readings at least two weeks apart). That rate is used to predict the date each mileage will be reached.
