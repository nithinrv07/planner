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

## Hackathons from Gmail

1. Run `supabase/mail.sql` in the Supabase SQL editor.
2. In the planner, open Check out and follow "Connect Gmail". It gives you a script to paste into script.google.com, in the Google account that gets the emails.

Every hour the script sends new contest emails from your own email domain to `/api/mail`. That reads the dates, prize and link (`server/mail.js`) and keeps those, not the email.

## Timetable and exams from a photo

In Study, a photo or PDF of a timetable or exam schedule is read by Gemini (`api/schedule.js`, `src/lib/schedule.js`, needs `AI_API_KEY`). Unlike a project plan, the picture or PDF itself is sent to Google. The server does not keep it, and only the rows you tick are saved.

## Phone widget

Run `supabase/calendar.sql`. Settings then gives each person a private calendar link (`/api/calendar`) to add to Google Calendar, whose Home screen widget shows it.

## Project plans

Run `supabase/projects.sql`. It adds plan versions, checks and updates for projects. The calculations are in `src/lib/progress.js`.

To have plans read for you, make a free Gemini key at aistudio.google.com/apikey and save it in Vercel as `AI_API_KEY`, then redeploy. On the free tier Google may use what is sent, and its staff may read it.

A project with a plan has its own page (`#plan/<id>`, `src/components/ProjectPage.jsx`): progress, what to do next, milestones and tasks.

**Check** (`api/check.js`, `server/check.js`, `server/github.js`) reads a public GitHub repo, compares it with the checklists and saves the result. Every "found" needs a file and a quoted line that really exist at that commit. The repo's code is never run. `GITHUB_TOKEN` is optional: a fine-grained token with "Public repositories (read-only)" raises GitHub's hourly limit.

A plan can be pasted or taken from a PDF, Word (DOCX), text or Markdown file. The file is read in the browser (`src/lib/files.js`) and never uploaded; only the text you see in the box is sent.

GitHub runs the tests after every push (`.github/workflows/tests.yml`). The Check button reads that result: only a commit with passing tests can take a task past 80% without your own confirmation.

**Updates** (`api/update.js`, `src/lib/update.js`) turns a written update into proposed changes. Only the ones you tick are saved. Adding or dropping a task makes a new version of the plan, and the original never changes. A status you correct yourself is never overwritten by a check, which can only ask about it.

**Done** beside a milestone confirms all its open tasks at once, as if you had pressed "I tested it, it works" on each. A later check may ask about them, but never changes them.

**+ Today** plans a project task for today (`date` on the same task, no copy). A tick in Today is the task's status: code counts as built (80%) until it is tested or a check confirms it. Milestones and due tasks are in the calendar and in the alerts, and a project deadline on the day of an exam or hackathon, or the day before, gives a warning.

An open page switches to a new version by itself if nobody has touched it yet, and shows a popup with "Update now" otherwise (`src/lib/newVersion.js`). After an update a popup lists what is new. Add an entry with the next `id` to `src/news.json` for every change that people will notice.

## Where things are

| Path | What |
|---|---|
| `src/lib/calc.js`, `src/lib/dates.js` | Date and money calculations, as pure functions |
| `src/lib/backend.js` | `listen`, `save`, `patch`, `del` for this browser and for Supabase |
| `src/lib/state.js` | Shows changes at once and rolls back failed saves |
| `src/tabs` | The tabs |
| `tests` | `npm test`. The database rules run in an in-memory Postgres |
