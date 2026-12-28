# Planner

A personal planner for tasks, hackathons, exams, trips, projects, ideas, a diary and money.
React, Tailwind CSS and Vite, with Supabase for sign-in and storage.

## Run it

```bash
npm install
npm run dev
```

Without Supabase settings, everything is saved in the current browser only.

## Connect Supabase

1. Create a project at supabase.com and run `supabase/schema.sql` in its SQL editor.
2. Copy `.env.example` to `.env` and fill in the project URL and the **publishable** (or anon) key. Never use the secret or `service_role` key here: these values end up in the browser.
3. In Authentication, URL Configuration, add `http://localhost:5173` and your live address as redirect URLs.
4. Email links work straight away. The "Continue with Google" button appears once the Google provider is turned on in Supabase.
5. After your first sign-in, turn off new sign-ups in Supabase if only you will use it.

On Vercel, add the same two variables to the project and deploy again.

## Phone alerts

1. Make a key pair with `npx web-push generate-vapid-keys`. On Vercel, save it as `VITE_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`, then deploy. The private key stays on the server.
2. Put your live address in `tick` in `supabase/reminders.sql`, then run that file in the Supabase SQL editor.
3. In the planner, open Settings and press "Turn on alerts" on each device.

Every 5 minutes the database calls `/api/send-reminders`, which works out what is due (`src/lib/reminders.js`) and sends it.

## Where things are

| Path | What |
|---|---|
| `src/lib/calc.js`, `src/lib/dates.js` | Date and money calculations, as pure functions |
| `src/lib/backend.js` | `listen`, `save`, `patch`, `del` for this browser and for Supabase |
| `src/lib/state.js` | Shows changes at once and rolls back failed saves |
| `src/tabs` | The five tabs |
| `tests` | `npm test`. The database rules run in an in-memory Postgres |
