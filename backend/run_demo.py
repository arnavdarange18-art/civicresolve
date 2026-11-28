"""Run the local CivicResolve API, optionally with the compiled web app."""
import argparse
import json
import asyncio
import logging
import os
import secrets
from contextlib import asynccontextmanager, suppress
from pathlib import Path

BASE = Path(__file__).resolve().parent


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--web", action="store_true", help="Serve the compiled web app on port 5173")
    args.add_argument("--port", type=int)
    args.add_argument("--firebase-project", help="Firebase project ID for a separate Vite dev server")
    options = args.parse_args()
    if options.web:
        manifest = BASE.parent / "frontend" / "dist" / "auth-config.json"
        project_id = json.loads(manifest.read_text(encoding="utf-8"))["projectId"]
    else:
        project_id = options.firebase_project or os.getenv("CIVIC_FIREBASE_PROJECT_ID")
    if project_id:
        os.environ["CIVIC_FIREBASE_PROJECT_ID"] = project_id
    else:
        os.environ.pop("CIVIC_FIREBASE_PROJECT_ID", None)
    os.environ["DEV_MODE"] = "1"
    os.environ["CIVIC_DEMO_PORTAL"] = "1"
    os.environ.setdefault("JOB_KEY", secrets.token_urlsafe())
    os.environ.setdefault("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173")
    os.environ.setdefault("CIVIC_LOCAL_DB", str(BASE / ".local" / "civicresolve.sqlite3"))

    import uvicorn
    from fastapi import FastAPI
    from starlette.exceptions import HTTPException
    from starlette.staticfiles import StaticFiles
    from app.main import app, job_cluster, job_escalate, store
    from scripts.seed_demo import main as seed

    def maintain():
        with store.transaction():
            job_escalate()
            job_cluster()

    @asynccontextmanager
    async def lifespan(_app):
        with store.transaction():
            if not store.all():
                seed(["--n", "300"])
        maintain()

        async def refresh():
            while True:
                await asyncio.sleep(60)
                try:
                    await asyncio.to_thread(maintain)
                except Exception:
                    logging.exception("Local jobs failed; retrying in one minute")

        task = asyncio.create_task(refresh())
        try:
            yield
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

    if options.web:
        class WebFiles(StaticFiles):
            async def get_response(self, path, scope):
                try:
                    return await super().get_response(path, scope)
                except HTTPException as err:
                    if err.status_code == 404 and not Path(path).suffix:
                        return await super().get_response("index.html", scope)
                    raise

        server = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
        server.mount("/api", app)
        server.mount("/", WebFiles(directory=BASE.parent / "frontend" / "dist", html=True))
    else:
        app.router.lifespan_context = lifespan
        server = app
    uvicorn.run(server, host="127.0.0.1", port=options.port or (5173 if options.web else 8000))


if __name__ == "__main__":
    main()
