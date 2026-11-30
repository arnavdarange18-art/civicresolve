# Deploy CivicResolve

## Publish an update to the existing site

1. Push the tested commit to `main` in `arnavdarange18-art/civicresolve`. The connected Vercel project, `civicresolve`, builds from the repository root. Install and build commands, output directory, API rewrites and security headers are versioned in [vercel.json](vercel.json).
2. In Vercel → Deployments, check that the **Production** deployment for that commit is **Ready**. Vercel serves the Vite frontend from `frontend/dist` and the Python function from [api/index.py](api/index.py). Browser and API share one origin. Python dependencies come from the root [requirements.txt](requirements.txt).
3. Open the site and check that the health response contains `"ok": true` and `"dev": false`. To check Firebase and Neon too, sign in with Google, open a known complaint, and open the officer directory as an admin. [Live site](https://civicresolve-murex.vercel.app) · [API health](https://civicresolve-murex.vercel.app/api/health) · [Admin dashboard](https://civicresolve-murex.vercel.app/staff/admin)

A routine release reuses the existing Neon database and Firebase project. Seeding sample complaints and importing SQLite are separate operations. If an application release fails, the prior working deployment can be promoted in Vercel. Database and Firebase changes have their own recovery procedures.

## Production settings

Use **Settings → Environment Variables → Production** in Vercel. Redeploy after changing settings so both the browser build and the function pick them up. All `VITE_` values are public browser configuration.

| Setting | Production configuration |
|---|---|
| `VITE_API_URL` | `/api` on the live origin |
| `VITE_CHUNKED_VIDEO` | `1` for chunked video uploads and downloads |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_APP_ID` | Corresponding public values from the existing Firebase Web app settings |
| `VITE_FIREBASE_AUTH_DOMAIN` | `civicresolve-cac51.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID`, `CIVIC_FIREBASE_PROJECT_ID` | Both use `civicresolve-cac51` |
| `DEV_MODE` | `0` for production |
| `DATABASE_URL` | Server secret containing the existing Neon pooled PostgreSQL URL for `civicresolve_runtime`, with TLS enabled |
| `JOB_KEY` | Server secret shared with the GitHub Actions repository secret of the same name |

**Neon Free** stores complaints, timelines, photo and video data, subscriptions, deadlines, clusters, and the backend’s role checks. For a new empty database, apply [neon_schema.sql](backend/scripts/neon_schema.sql) as the owner, create a restricted PostgreSQL login named `civicresolve_runtime`, then apply [neon_permissions.sql](backend/scripts/neon_permissions.sql). Use its pooled connection string in Vercel. Test recovery in a separate database before a data migration.

**Firebase Spark** handles email/password and Google sign-in. Enable both providers in Firebase Authentication and add `civicresolve-murex.vercel.app` under **Settings → Authorized domains**. Officer roles and departments are Firebase custom claims keyed by user ID. Include those claims in recovery backups alongside the Neon backup.

The admin directory connects automatically through Vercel’s production OpenID Connect identity. The workload identity provider and service-account identifiers are in [vercel.json](vercel.json). Google trusts the production environment of this Vercel team and project. The service account has the Firebase permissions `firebaseauth.users.get` and `firebaseauth.users.update`. If Google login succeeds but the directory fails, check that production trust and its service-account binding. For officers, the admin selects a user and department and chooses **Assign officer**. The officer can refresh to pick up the assignment.

**Optional email updates** require a mail account and Vercel server settings `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and `FRONTEND_URL=https://civicresolve-murex.vercel.app`. Production currently has no SMTP configuration.

## Scheduled jobs

GitHub Actions runs [scheduled-jobs](.github/workflows/jobs.yml) from the default branch, `main`. Set these under **GitHub repository → Settings → Secrets and variables → Actions → Secrets**.

| Repository secret | Value |
|---|---|
| `BACKEND_URL` | `https://civicresolve-murex.vercel.app/api` including `/api` and without a trailing slash |
| `JOB_KEY` | The same private value as Vercel’s production `JOB_KEY` |

| Job | Schedule (UTC) | Request relative to `BACKEND_URL` | Result |
|---|---|---|---|
| Health | Every 10 minutes | `GET /health` | Checks API availability |
| Escalate | At minutes 0 and 30 each hour | `POST /jobs/escalate` | Advances overdue cases that qualify and returns the number escalated |
| Cluster | At minute 5 each hour | `POST /jobs/cluster` | Rebuilds hotspots from active complaints and returns the cluster count |

Escalation and clustering send the secret in the `X-Job-Key` header. Health needs only the URL. The workflow checks for missing secrets before issuing a request and allows four retries with a 15-second delay inside a five-minute job timeout. Scheduled start times can slip. Health pings do not guarantee an always-warm API or database. Usage counts toward the existing free-plan allowances.

To check connectivity, open **Actions → scheduled-jobs → Run workflow**, choose `main` and `health`, then inspect **Call the backend**. To verify automatic execution, filter the workflow history to **schedule**, open a fresh run, and read the selected job and JSON result. A successful escalation can return zero. Manually dispatching `escalate` or `cluster` performs real production work. [Workflow runs](https://github.com/arnavdarange18-art/civicresolve/actions/workflows/jobs.yml)

If the URL is missing, check the repository **Secrets** tab. For a 404, verify the base URL includes `/api`. For a 401 on a job, check that the GitHub secret matches the key on the active Vercel deployment. When rotating the key, update both secret stores and redeploy Vercel.
