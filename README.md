# CivicResolve AI 

AI grievance classification, priority scoring, duplicate detection, hotspot clustering and an officer queue. The live portal runs on Vercel Hobby with Neon Free for persistent data and Firebase Spark for sign-in and roles. GitHub Actions runs scheduled maintenance. [Open CivicResolve](https://civicresolve-murex.vercel.app)

## Run locally

Install Python 3.11+ and Node.js 22+ with npm. From the project root:

```bash
python -m pip install -r backend/requirements.txt
python start.py
```

Open http://127.0.0.1:5173. The local app runs the supplied classifiers on your machine, saves its state in SQLite and seeds example cases once. See [START_HERE.md](START_HERE.md) for the demo roles and the hot-reload development setup.

## Production deployment

Pushing to `main` deploys the frontend and FastAPI backend to Vercel. The live API shares the site’s origin under `/api`. Complaints and media persist in Neon across deployments. Firebase Authentication holds each officer’s role and department.

GitHub Actions checks API health every 10 minutes, checks overdue complaints every 30 minutes, and rebuilds hotspots hourly. The deployment guide covers the production settings, job secrets, and how to verify a release. [Deployment guide](DEPLOYMENT.md) · [Live API health](https://civicresolve-murex.vercel.app/api/health)

## Pages
Citizen (English and Hindi, switch in the header): landing, sign-in, home (filters, "Updated" badges, updates panel), report (voice input, photo, AI preview, duplicate join), track, repeat-problem hotspots map, open data, settings.
Officer (`/staff`, English): priority queue, case detail (photo, escalation chain, move to another department, status update), hotspots map, analytics, phone-sized field view, settings.
Admin (`/staff/admin`): per-category response deadlines, and giving someone the staff or admin role.

Photos are shrunk in the browser to about 100-300 KB and stored inside the complaint document. Signed-in reporters can also record a 30-second video with optional microphone audio or attach an MP4, WebM or MOV file up to 8 MiB. Each video is available to its uploader, the responsible department’s officers and admins. The local server saves videos in SQLite. The live app transfers videos in chunks and stores the completed clip in Neon. Complaint and hotspot pages also offer PDF downloads using the viewer’s existing access.

## Email updates (optional, free)
The backend supports bilingual email updates for complaint status changes when SMTP is configured. See the optional mail settings in the [deployment guide](DEPLOYMENT.md).

## Installing and offline
The app is an installable PWA (PNG and maskable icons, shortcuts). Pages and the shell load offline; public tracking and open-data responses are cached and the network always wins when online. Personal data is never cached.

## Verification

From the backend folder, install the test requirements with `python -m pip install -r requirements-dev.txt`, then run `python -m pytest -q`. Set `CR_FAKE_FS=1` to exercise the Firestore adapter on its test double. For an isolated SQLite API run, set `CIVIC_LOCAL_DB` to a fresh temporary database path before running the tests.

The citizen interface supports English and Hindi. Reports can be written in English, Hindi or Hinglish. The officer console and the model's subcategory labels use English. Speech input requires a supported browser and microphone permission. Map tiles require internet access. Google sign-in requires a configured Firebase Web app.
