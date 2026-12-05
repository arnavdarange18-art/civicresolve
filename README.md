# CivicResolve AI

**[Open the live portal →](https://civicresolve-murex.vercel.app)** · [Download project documentation (PDF, 23 pages)](https://github.com/arnavdarange18-art/civicresolve/raw/refs/heads/main/docs/CivicResolve_AI_Complete_Project_Documentation.pdf) · [Deployment guide](DEPLOYMENT.md) · [API health](https://civicresolve-murex.vercel.app/api/health)

A resident reports a broken streetlight on the way home. Another resident can join the same complaint. The street lighting officer sees one case, its priority and its deadline. After the repair, the residents can check the timeline and reopen the case if the light is still out.

## From street to resolution

![Complaint flow from reporting and matching through the department queue, resolution and citizen review. Reopened cases return to the queue. Overdue cases record an escalation in the timeline.](docs/complaint-flow.png)

| Workspace | What you can do |
| --- | --- |
| Citizen | Report in English, Hindi or Hinglish. Add location, a photo or a video, track updates, and explore the public hotspot map. The citizen interface supports English and Hindi. |
| Officer | Work through the department queue, view case evidence, update status, transfer a case, and export reports. The English console includes a phone-sized field view. |
| Admin | Set response deadlines, assign officers to departments through the Firebase directory, and review cases and hotspots across departments. |

Signed-in reporters can record up to 30 seconds of video with optional audio or upload an MP4, WebM or MOV file up to 8 MiB. Video access is limited to the uploader, the responsible department’s officers and admins. PDF exports follow the viewer’s existing access, including the staff map’s **Download all hotspots as PDF** button.

## Final verification

| Check | Observed result |
| --- | --- |
| Live mobile workflow | **Passed in Pixel 7 browser emulation.** A test citizen submitted a complaint using automatic location with simulated GPS, a photo and a video. The Public Works test officer viewed the photo, played the video and resolved the case. The citizen reopened it, and the status and timeline persisted after reload. |
| Physical phone | **Unconfirmed.** A separate phone attempt produced no matching saved complaint under the test account. Physical GPS and camera capture remain unverified. The phone test account was disabled afterward. |
| Scheduled jobs | On 30 November 2026 the automatic escalation run escalated one complaint to the Executive Engineer. The automatic clustering run returned 20 hotspots, and the live map displayed 20 entries and 20 markers. [Escalation run](https://github.com/arnavdarange18-art/civicresolve/actions/runs/46335478032) · [Clustering run](https://github.com/arnavdarange18-art/civicresolve/actions/runs/46346247340) |
| PDF downloads | The complaint PDF included the escalation timeline entry. The combined admin export produced 20 pages, one per hotspot. Categories, counts, radii, priorities and complaint IDs matched the live records. The staff hotspot endpoint rejected a signed-out request. |

### Backup and recovery drill

A read-only Neon snapshot was restored into a separate local PostgreSQL database. Firebase account IDs and role data were restored into the local Authentication emulator.

| What was compared | Recovery result |
| --- | --- |
| Original complaint history | **178 of 178 complaints** and **742 original timeline events** recovered in order. The original records had no attachments. |
| Full snapshot, including later cases | **181 complaints and 756 timeline events** restored. All seven restored database tables matched their source checksums. |
| Attachments in the full snapshot | **3 photos and 2 videos** restored. Video references matched the stored files, and the recovered mobile-test video decoded successfully. |
| Firebase access | **6 of 6 user IDs** matched the snapshot. All custom claims, including roles and departments, and all disabled flags matched across one admin, two officers and three citizens. |

These counts describe the tested snapshot. The recovery drill wrote to local services and used the existing free plans.

## Run locally

With Python 3.11+ and Node.js 22+ with npm installed, run these commands from the repository root.

```bash
python -m pip install -r backend/requirements.txt
python start.py
```

Open the local portal in your browser. The demo runs the supplied classifiers locally, stores its data in SQLite, and seeds example cases once. [Local portal](http://127.0.0.1:5173) · [Demo roles and development setup](START_HERE.md)

To run the backend tests from the repository root:

```bash
cd backend
python -m pip install -r requirements-dev.txt
python -m pytest -q
```

Set `CR_FAKE_FS=1` to test the Firestore adapter against its test double. Set `CIVIC_LOCAL_DB` to a fresh temporary database path for an isolated SQLite API run.

## How the live site runs

| Service | Responsibility |
| --- | --- |
| Vercel Hobby | Serves the frontend and FastAPI backend on the same origin under `/api`. Updates to `main` trigger deployment. |
| Neon Free | Persists complaints, timelines and media across releases. The live app transfers videos in chunks. |
| Firebase Spark | Handles Google and email/password sign-in. Custom claims store officer roles and departments. |
| GitHub Actions | Schedules API health checks every 10 minutes, overdue-case escalation every 30 minutes and hotspot clustering hourly. [Workflow](.github/workflows/jobs.yml) |

The installable web app caches its shell and public tracking and open-data responses for offline use. Map tiles require internet access. Voice input requires browser support and microphone permission. Bilingual email notifications require SMTP configuration. [Production settings and operations](DEPLOYMENT.md)
