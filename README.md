# CivicResolve AI (SIH26-S02)

AI grievance classification, priority scoring, duplicate detection, hotspot clustering and an officer queue. Runs entirely on free tiers: Firebase Spark, Render free, GitHub Actions.

## Run locally

Install Python 3.11+ and Node.js 22+ with npm. From the project root:

```bash
python -m pip install -r backend/requirements.txt
python start.py
```

Open http://127.0.0.1:5173. The local app runs the supplied classifiers on your machine, saves its state in SQLite and seeds example cases once. See [START_HERE.md](START_HERE.md) for the demo roles and the hot-reload development setup.

## Deploy free
1. **Firebase**: create a project on the Spark plan (no billing). Enable Firestore and the Email/Password and Google sign-in providers in Firebase Authentication. Deploy `firestore.rules` and `firestore.indexes.json` (`firebase deploy --only firestore`).
2. **Backend (Render free)**: connect the repo, `render.yaml` defines the service. Set `FIREBASE_CREDENTIALS` (service-account JSON on one line), `JOB_KEY`, `ALLOWED_ORIGINS` (your Hosting URL). Leave `DEV_MODE` unset. Free instances sleep after 15 min and take about a minute to wake; the app shows a "server waking" banner and retries.
3. **Officer assignments**: sign in to the admin dashboard, choose a Firebase user and department, and click **Assign officer**. Both values are stored as Firebase Authentication custom claims. Use the same Firebase project for local and deployed builds. The backend identity needs Firebase Authentication user-management permission (for example, Firebase Authentication Admin). The officer can refresh the app to pick up the assignment. On loopback, the project owner can choose **Connect Firebase directory** if the backend has no server credentials. That Google access token is used only for directory operations and is held in memory while the form is open.
4. **Frontend**: for a cloud deployment, copy `frontend/.env.example` to `.env`, fill the Firebase web config and `VITE_API_URL`, then `npm run build` and `firebase deploy --only hosting`.
5. **Jobs**: add repo secrets `BACKEND_URL` and `JOB_KEY`. `.github/workflows/jobs.yml` runs escalation (30 min), clustering (hourly) and a keep-alive ping (10 min). GitHub may delay runs and pauses schedules after 60 days of repo inactivity.

## Pages
Citizen (English and Hindi, switch in the header): landing, sign-in, home (filters, "Updated" badges, updates panel), report (voice input, photo, AI preview, duplicate join), track, repeat-problem hotspots map, open data, settings.
Officer (`/staff`, English): priority queue, case detail (photo, escalation chain, move to another department, status update), hotspots map, analytics, phone-sized field view, settings.
Admin (`/staff/admin`): per-category response deadlines, and giving someone the staff or admin role.

Photos are shrunk in the browser to about 100-300 KB and stored inside the complaint document. Signed-in reporters can also record a 30-second video with optional microphone audio or attach an MP4, WebM or MOV file up to 8 MiB. Each video is available to its uploader, the responsible department’s officers and admins. The local server saves videos in SQLite. The Firestore adapter writes each clip in private chunks together with the complaint in one batch.

## Email updates (optional, free)
Citizens get an email (English and Hindi) when a complaint is received, assigned, started, resolved, escalated or moved to another department. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` and `FRONTEND_URL` on Render (a Gmail app password works). Without them nothing is sent. Emails are kept in a separate `notify` collection that clients cannot read. SMS and push are not free, so they are not built.

## Installing and offline
The app is an installable PWA (PNG and maskable icons, shortcuts). Pages and the shell load offline; public tracking and open-data responses are cached and the network always wins when online. Personal data is never cached.

## Verification

From the backend folder, install the test requirements with `python -m pip install -r requirements-dev.txt`, then run `python -m pytest -q`. Set `CR_FAKE_FS=1` to exercise the Firestore adapter on its test double. For an isolated SQLite API run, set `CIVIC_LOCAL_DB` to a fresh temporary database path before running the tests.

The citizen interface supports English and Hindi. Reports can be written in English, Hindi or Hinglish. The officer console and the model's subcategory labels use English. Speech input requires a supported browser and microphone permission. Map tiles require internet access. Google sign-in, cloud Firestore and actual email delivery require a configured deployment.
