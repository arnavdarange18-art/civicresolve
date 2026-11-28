"""Settings, read from environment variables (see backend/.env.example)."""
import os

DEV_MODE = os.getenv("DEV_MODE", "0") == "1"            # in-memory store, dev tokens, no Firebase needed
FIREBASE_PROJECT_ID = os.getenv("CIVIC_FIREBASE_PROJECT_ID", "").strip()
LOCAL_AUTH = DEV_MODE and not FIREBASE_PROJECT_ID
JOB_KEY = os.getenv("JOB_KEY", "")              # shared secret for /jobs/* (GitHub Actions)
ALLOWED_ORIGINS = [o for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o]
FIREBASE_CREDENTIALS = os.getenv("FIREBASE_CREDENTIALS", "")   # service-account JSON (string) for production

# Geo grid: ~0.005 degrees is about 550 m. Cells let Firestore find neighbours without PostGIS.
CITY_LAT = float(os.getenv("CITY_LAT", "28.6139"))
CELL_DEG = 0.005
DUPLICATE_RADIUS_M = 500
