# Run CivicResolve locally

From this project folder, use Python 3.11+ and Node.js 22+ with npm.

```powershell
python -m pip install -r backend/requirements.txt
python start.py
```

Open **http://127.0.0.1:5173**. The launcher installs the frontend packages when needed, builds the interface and serves it with the API. The first launch creates sample reports and their hotspots. Subsequent launches keep your cases, images, deadlines and tracking IDs in `backend/.local/civicresolve.sqlite3`. To stop the server, press Ctrl+C in its terminal.

Open **Sign in** to use your email and password, or **Create account** to register as a citizen. Local accounts and complaint history persist across restarts. To try an officer or admin workflow, expand **Explore with a demo account** on the sign-in page.

- **Priya** can file a report, attach a photo, record or upload a video, confirm a suggested duplicate and track a case. Open the complaint and choose **View video** to play the attachment. Once an officer marks it resolved, she can confirm the fix or reopen it.
- **A. Khan** manages the Public Works queue. Choose a road complaint to see both sides of a case with this officer.
- **Control room** can work across departments and adjust response deadlines.

The local server refreshes escalations and hotspots every minute while running, and on restart. The app labels the New Delhi sample location. Use GPS or enter coordinates to report a different location.

## Connect a Firebase project

1. In Firebase Console, open your project and register a Web app under **Project settings → General → Your apps**.
2. Under **Authentication → Sign-in method**, enable **Email/Password** and **Google**. Choose the project support email when enabling Google. Under **Authentication → Settings → Authorized domains**, add the address you use locally, such as `127.0.0.1` or `localhost`.
3. Copy the Web app’s four public configuration values into `frontend/.env.local`:

```dotenv
VITE_FIREBASE_API_KEY=<apiKey>
VITE_FIREBASE_AUTH_DOMAIN=<authDomain>
VITE_FIREBASE_PROJECT_ID=<projectId>
VITE_FIREBASE_APP_ID=<appId>
```

4. Restart with `python start.py`. Both account pages now offer Google sign-in and email/password. Firebase handles identity and the local API verifies its ID tokens. Complaints continue to use the existing local SQLite database. Firebase gives users their own UIDs, so an earlier demo account and a Firebase account have separate complaint histories.

For the two-terminal development setup, start the backend with `python backend/run_demo.py --firebase-project YOUR_PROJECT_ID` and run Vite with the same public configuration. The local authentication integration needs only the public Web app config. For the live Vercel, Neon and Firebase setup, see the [deployment guide](DEPLOYMENT.md).

## Developing with hot reload

In one terminal run `python backend/run_demo.py`. In another, run `cd frontend`, `npm ci` and `npm run dev`. Open the Vite address using localhost. The frontend uses the API at http://localhost:8000 by default. The one-command launcher uses a same-origin API under `/api`.

Production settings, scheduled jobs and optional email delivery are documented in the [deployment guide](DEPLOYMENT.md).
