"""Build and serve CivicResolve locally with its bundled ML models."""
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
frontend = ROOT / "frontend"
npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
if not npm:
    sys.exit("Install Node.js and npm, then run python start.py again.")
if not (frontend / "node_modules" / ".bin" / "vite").exists() and not (frontend / "node_modules" / ".bin" / "vite.cmd").exists():
    subprocess.run([npm, "ci", "--no-audit", "--no-fund"], cwd=frontend, check=True)
subprocess.run([npm, "run", "build"], cwd=frontend, check=True,
               env={**os.environ, "VITE_API_URL": "/api", "VITE_LOCAL_DATA": "1"})
print("Starting CivicResolve at http://127.0.0.1:5173", flush=True)
subprocess.run([sys.executable, str(ROOT / "backend" / "run_demo.py"), "--web"], check=True)
