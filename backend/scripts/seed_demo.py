"""Fill the system with demo complaints so dashboards, hotspots and duplicates show real model output.

    cd backend
    DEV_MODE=1 python -m scripts.seed_demo --n 300            # in-memory, just to try it (data vanishes on exit)
    FIREBASE_CREDENTIALS='{...}' python -m scripts.seed_demo --n 300 --city-lat 28.6139 --city-lng 77.2090   # real Firestore

Complaint text comes from scripts/data/demo_complaints.csv (hand-written, English / Hinglish / Hindi).
Locations are made up: each category gets two "problem spots" near the city centre, with ~60 m of scatter, so clusters appear.
"""
import argparse
import csv
import math
import random
from pathlib import Path

from app.auth import Principal
from app.main import CreateIn, PreviewIn, StatusIn, create, preview, set_status

DATA = Path(__file__).parent / "data" / "demo_complaints.csv"
ADMIN = Principal("seed-admin", "admin")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=300)
    ap.add_argument("--city-lat", type=float, default=28.6139)
    ap.add_argument("--city-lng", type=float, default=77.2090)
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args(argv)
    rnd = random.Random(a.seed)
    rows = list(csv.DictReader(open(DATA, encoding="utf-8")))
    rnd.shuffle(rows)
    rows = (rows * (a.n // len(rows) + 1))[: a.n]

    def offset(km_n, km_e):
        return a.city_lat + km_n / 111.0, a.city_lng + km_e / (111.0 * math.cos(math.radians(a.city_lat)))

    spots = {}
    made = joined = 0
    for i, r in enumerate(rows):
        cat = r["category"]
        if cat not in spots:
            spots[cat] = [offset(rnd.uniform(-3, 3), rnd.uniform(-3, 3)) for _ in range(2)]
        lat0, lng0 = rnd.choice(spots[cat])
        dlat, dlng = rnd.gauss(0, 0.06) / 111.0, rnd.gauss(0, 0.06) / (111.0 * math.cos(math.radians(a.city_lat)))
        body = CreateIn(text=r["text"], lat=lat0 + dlat, lng=lng0 + dlng, label="Seeded demo location")
        pv = preview(PreviewIn(text=body.text, lat=body.lat, lng=body.lng))
        if pv["duplicates"] and rnd.random() < 0.5:   # the citizen "confirms" the suggested match
            body.join_id = pv["duplicates"][0]["id"]
            joined += 1
        res = create(body, Principal(f"seed-user-{i}", "citizen"))
        made += 1
        if not res["joined"] and rnd.random() < 0.35:   # some complaints progress, so the dashboards are not all "received"
            status = rnd.choice(["assigned", "in_progress", "resolved"])
            note = "Seeded: fixed on site" if status == "resolved" else "Seeded: crew booked"
            set_status(res["id"], StatusIn(status=status, note=note, assignee="Demo officer"), ADMIN)
    print(f"submitted {made} reports ({joined} joined an existing complaint) across {len(spots)} categories")


if __name__ == "__main__":
    main()
