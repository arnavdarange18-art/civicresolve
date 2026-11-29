import os

from datetime import datetime, timedelta, timezone  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.main as _m  # noqa: E402
from app.main import app  # noqa: E402

if os.environ.get("CR_FAKE_FS"):   # replay every test against FirestoreStore code, on a fake Firestore client
    from tests.fake_firestore import fake_store
    _m.store = fake_store()
store = _m.store

client = TestClient(app)
CITIZEN = {"Authorization": "Bearer dev:priya:citizen"}
CITIZEN2 = {"Authorization": "Bearer dev:amit:citizen"}
PWD = {"Authorization": "Bearer dev:khan:staff:Public Works Department (PWD)"}
WATER = {"Authorization": "Bearer dev:joshi:staff:Municipal Water Supply & Sewerage Board"}
LAT, LNG = 28.6139, 77.2090
POTHOLE = "road pe bada gaddha hai school ke paas, 3 din se aise hi hai, bachche gir rahe hain"


def test_health():
    r = client.get("/health").json()
    assert r["ok"] and r["dev"]


@pytest.mark.parametrize("text,category", [
    ("road pe bada gaddha hai school ke paas", "Roads & Footpaths"),
    ("Water supply has stopped in our lane since yesterday morning", "Water Supply"),
    ("बिजली का तार सड़क पर गिरा है, बच्चे खेल रहे हैं", "Electricity & Power"),
])
def test_preview_categories(text, category):
    r = client.post("/complaints/preview", json={"text": text, "lat": LAT, "lng": LNG}).json()
    assert r["category"] == category
    assert r["department"]
    assert "embedding" not in r


def test_safety_override_is_critical():
    r = client.post("/complaints/preview", json={"text": "बिजली का तार सड़क पर गिरा है, बच्चे खेल रहे हैं", "lat": LAT, "lng": LNG}).json()
    assert r["priority"]["safety"] and r["priority"]["score"] >= 90 and r["priority"]["label"] == "Critical"
    assert r["sla_hours"] == 2


def test_vague_text_needs_review():
    r = client.post("/complaints/preview", json={"text": "kuch problem hai yahan", "lat": LAT, "lng": LNG}).json()
    assert r["needs_review"] is True and len(r["top3"]) == 3


def test_create_requires_sign_in_and_validates():
    assert client.post("/complaints", json={"text": POTHOLE, "lat": LAT, "lng": LNG}).status_code == 401
    assert client.post("/complaints", json={"text": "x", "lat": LAT, "lng": LNG}, headers=CITIZEN).status_code == 422
    assert client.post("/complaints", json={"text": POTHOLE, "lat": 999, "lng": LNG}, headers=CITIZEN).status_code == 422


def test_create_duplicate_join_and_track_privacy():
    a = client.post("/complaints", json={"text": POTHOLE, "lat": LAT, "lng": LNG, "label": "Sector 14"}, headers=CITIZEN).json()
    cid = a["id"]
    # a neighbour describes the same pothole 60 m away: preview offers the match, citizen joins it
    near = {"text": "school ke paas road pe gaddha hai, bachche gir rahe hain", "lat": LAT + 0.0005, "lng": LNG}
    assert client.post("/complaints/preview", json=near).json()["duplicates"] == []
    pv = client.post("/complaints/preview", json=near, headers=CITIZEN2).json()
    assert pv["duplicates"] and pv["duplicates"][0]["id"] == cid
    j = client.post("/complaints", json={**near, "join_id": cid}, headers=CITIZEN2).json()
    assert j == {"id": cid, "joined": True}
    assert client.post("/complaints", json={**near, "join_id": cid}, headers=CITIZEN2).status_code == 409

    pub = client.get(f"/track/{cid}").json()
    assert pub["reports"] == 2
    blob = str(pub)
    assert "priya" not in blob and "amit" not in blob and "gaddha" not in blob      # no user ids, no complaint text
    assert "location" not in pub
    # only the owner (or staff) sees the text
    assert client.get(f"/complaints/{cid}", headers=CITIZEN).json()["text"] == POTHOLE
    assert client.get(f"/complaints/{cid}", headers={"Authorization": "Bearer dev:stranger:citizen"}).status_code == 403
    assert client.get("/track/CR-0000-000000").status_code == 404


def test_my_complaints():
    rows = client.get("/me/complaints", headers=CITIZEN).json()
    assert rows and all("text" not in r for r in rows)


def test_staff_queue_and_status_rules():
    cid = client.get("/me/complaints", headers=CITIZEN).json()[0]["id"]
    assert client.get("/staff/queue", headers=CITIZEN).status_code == 403
    q = client.get("/staff/queue", headers=PWD).json()
    assert q and q[0]["priority"]["score"] >= q[-1]["priority"]["score"]
    assert all(r["department"] == "Public Works Department (PWD)" for r in q)
    assert client.get("/staff/queue", headers=WATER).json() == []                   # other department sees nothing here
    assert client.patch(f"/staff/complaints/{cid}/status", json={"status": "in_progress"}, headers=WATER).status_code == 403
    assert client.patch(f"/staff/complaints/{cid}/status", json={"status": "resolved"}, headers=PWD).status_code == 422
    ok = client.patch(f"/staff/complaints/{cid}/status", json={"status": "in_progress", "note": "crew booked", "assignee": "R. Verma"}, headers=PWD)
    assert ok.status_code == 200 and ok.json()["status"] == "in_progress"
    done = client.patch(f"/staff/complaints/{cid}/status", json={"status": "resolved", "note": "patched"}, headers=PWD).json()
    assert done["status"] == "resolved"
    assert store.get(cid)["active"] is False


def test_escalation_job():
    assert client.post("/jobs/escalate").status_code == 401
    assert client.post("/jobs/escalate", headers={"X-Job-Key": "wrong"}).status_code == 401
    a = client.post("/complaints", json={"text": "Water supply has stopped in our lane since yesterday", "lat": LAT + 0.02, "lng": LNG}, headers=CITIZEN).json()
    store.update(a["id"], {"due_at": (datetime.now(timezone.utc) - timedelta(hours=30)).isoformat()})   # 30 h late -> level 2
    r = client.post("/jobs/escalate", headers={"X-Job-Key": "test-key"}).json()
    assert r["escalated"] >= 1
    assert client.get(f"/track/{a['id']}").json()["escalation_level"] == 2
    assert client.post("/jobs/escalate", headers={"X-Job-Key": "test-key"}).json()["escalated"] == 0     # idempotent


def test_cluster_job():
    for i in range(5):
        client.post("/complaints", json={"text": "sewage overflow on the road, gutter ka paani bhar gaya hai",
                                         "lat": 28.7 + i * 0.0003, "lng": 77.3}, headers={"Authorization": f"Bearer dev:u{i}:citizen"})
    assert client.post("/jobs/cluster", headers={"X-Job-Key": "test-key"}).json()["clusters"] >= 1
    assert client.get("/staff/clusters", headers=PWD).json() == []
    cl = client.get("/staff/clusters", headers={"Authorization": "Bearer dev:root:admin"}).json()
    assert cl and cl[0]["count"] >= 4 and cl[0]["radius_m"] <= 200


def test_category_override_and_public_stats():
    r = client.post("/complaints", json={"text": "kuch problem hai yahan", "lat": LAT + 0.05, "lng": LNG, "category": "Streetlights"}, headers=CITIZEN).json()
    v = client.get(f"/track/{r['id']}").json()
    assert v["category"] == "Streetlights" and v["department"] == "Street Lighting Department"
    assert client.post("/complaints", json={"text": "kuch problem hai yahan", "lat": 1, "lng": 1, "category": "Nonsense"}, headers=CITIZEN).status_code == 422
    s = client.get("/public/stats").json()
    assert s["totals"]["total"] >= 1 and s["departments"]
    blob = str(s)
    assert "priya" not in blob and "gaddha" not in blob and "lat" not in blob


def _staff(dept="Public Works Department (PWD)"):
    return {"Authorization": f"Bearer dev:khan:staff:{dept}"}


def test_analytics_scoped_and_shaped():
    r = client.get("/staff/analytics", headers=_staff())
    assert r.status_code == 200
    d = r.json()
    assert {"total", "open", "resolved", "by_category", "daily", "by_priority"} <= d.keys()
    assert len(d["daily"]) == 14
    assert client.get("/staff/analytics").status_code == 401
    assert client.get("/staff/analytics", headers={"Authorization": "Bearer dev:a:citizen"}).status_code == 403


def test_admin_sla_edit_changes_new_deadlines():
    admin = {"Authorization": "Bearer dev:root:admin"}
    assert client.get("/admin/sla", headers=_staff()).status_code == 403
    assert client.put("/admin/sla", json={"hours": {"Nope": 5}}, headers=admin).status_code == 422
    assert client.put("/admin/sla", json={"hours": {"Roads & Footpaths": 0}}, headers=admin).status_code == 422
    r = client.put("/admin/sla", json={"hours": {"Roads & Footpaths": 12}}, headers=admin)
    assert r.json()["effective"]["Roads & Footpaths"] == 12
    p = client.post("/complaints/preview", json={"text": "road pe bada gaddha hai", "lat": 28.61, "lng": 77.2}).json()
    if p["category"] == "Roads & Footpaths" and not p["priority"]["safety"]:
        assert p["sla_hours"] == 12
    from app import priority
    priority.set_overrides({})


def test_photo_validation_and_owner_only_visibility():
    u = {"Authorization": "Bearer dev:photo1:citizen"}
    body = {"text": "gutter overflowing near market", "lat": 28.62, "lng": 77.21}
    assert client.post("/complaints", json={**body, "photo": "http://evil/x.jpg"}, headers=u).status_code == 422
    import base64
    import io
    from PIL import Image
    assert client.post("/complaints", json={**body, "photo": "data:image/jpeg;base64,/9j/4AAQ"}, headers=u).status_code == 422
    buf = io.BytesIO()
    Image.new("RGB", (8, 8)).save(buf, "PNG")
    image = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    ok = client.post("/complaints", json={**body, "photo": image}, headers=u)
    assert ok.status_code == 201
    cid = ok.json()["id"]
    assert "photo" not in client.get(f"/track/{cid}").json()
    assert client.get(f"/complaints/{cid}", headers=u).json()["photo"].startswith("data:image/jpeg")


def test_queue_rows_carry_location_for_field_view():
    rows = client.get("/staff/queue", headers={"Authorization": "Bearer dev:root:admin"}).json()
    if rows:
        assert {"lat", "lng"} <= rows[0]["location"].keys()


def test_public_hotspots_are_coarse():
    client.post("/jobs/cluster", headers={"X-Job-Key": "test-key"}, params={"min_reports": 1})
    rows = client.get("/public/hotspots").json()
    for r in rows:
        assert set(r) == {"category", "lat", "lng", "count", "radius_m"}
        assert round(r["lat"], 3) == r["lat"]


def test_reassign_moves_department_and_rules():
    from app import notify
    u = {"Authorization": "Bearer dev:reassign1:citizen"}
    cid = client.post("/complaints", json={"text": "street light not working on our lane for a week", "lat": 28.7, "lng": 77.3}, headers=u).json()["id"]
    import copy
    before = copy.deepcopy(store.get(cid))
    target = "Water Supply" if before["category"] != "Water Supply" else "Roads & Footpaths"
    assert client.patch(f"/staff/complaints/{cid}/reassign", json={"category": target}).status_code == 401
    other = {"Authorization": "Bearer dev:x:staff:Some Other Dept"}
    assert client.patch(f"/staff/complaints/{cid}/reassign", json={"category": target}, headers=other).status_code == 403
    mine = {"Authorization": f"Bearer dev:o:staff:{before['department']}"}
    assert client.patch(f"/staff/complaints/{cid}/reassign", json={"category": "Nope"}, headers=mine).status_code == 422
    assert client.patch(f"/staff/complaints/{cid}/reassign", json={"category": before["category"]}, headers=mine).status_code == 422
    r = client.patch(f"/staff/complaints/{cid}/reassign", json={"category": target, "note": "wrong team"}, headers=mine)
    assert r.status_code == 200 and r.json()["category"] == target
    after = store.get(cid)
    assert after["department"] != before["department"] and after["escalation_level"] == 0 and after["timeline"][-1]["status"] == "reassigned"
    # the old department can no longer touch it
    assert client.patch(f"/staff/complaints/{cid}/reassign", json={"category": before["category"]}, headers=mine).status_code == 403
    assert any(m["to"] == "reassign1@example.test" and "moved" in m["subject"] for m in notify.outbox)


def test_email_updates_on_create_status_and_escalation():
    from app import notify
    notify.outbox.clear()
    u = {"Authorization": "Bearer dev:mailme:citizen"}
    cid = client.post("/complaints", json={"text": "garbage not collected for four days near the market", "lat": 28.8, "lng": 77.4}, headers=u).json()["id"]
    assert notify.outbox[-1]["to"] == "mailme@example.test" and cid in notify.outbox[-1]["body"] and "शिकायत" in notify.outbox[-1]["body"]
    dept = store.get(cid)["department"]
    client.patch(f"/staff/complaints/{cid}/status", json={"status": "in_progress"}, headers={"Authorization": f"Bearer dev:o:staff:{dept}"})
    assert "being worked on" in notify.outbox[-1]["subject"]
    store.update(cid, {"due_at": (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()})
    client.post("/jobs/escalate", headers={"X-Job-Key": "test-key"})
    assert "escalated" in notify.outbox[-1]["subject"]
    # staff-visible complaint data never carries the email
    assert "mailme@example.test" not in str(store.get(cid))
def test_resolution_review_privacy_and_reopening():
    owner = {"Authorization": "Bearer dev:reviewer:citizen"}
    body = {"text": POTHOLE, "lat": 17.5, "lng": 78.5}
    cid = client.post("/complaints", json=body, headers=owner).json()["id"]
    assert client.get(f"/complaints/{cid}", headers=WATER).status_code == 403
    assert client.post("/complaints", headers=CITIZEN2, json={**body, "lat": 20, "join_id": cid}).status_code == 409
    url = f"/staff/complaints/{cid}/status"
    resolution = {"status": "resolved", "note": "Inspected by the crew", "assignee": "Officer R."}
    assert client.patch(url, headers=PWD, json=resolution).status_code == 200
    public = client.get(f"/track/{cid}").json()
    assert public["assignee"] is None and "Inspected by the crew" not in str(public)
    assert client.get(f"/complaints/{cid}", headers=owner).json()["can_review"]
    review = f"/complaints/{cid}/review"
    assert client.post(review, headers=CITIZEN2, json={"action": "confirm"}).status_code == 403
    assert client.post(review, headers=owner, json={"action": "reopen"}).json()["status"] == "in_progress"
    assert store.get(cid)["active"]
    client.patch(url, headers=PWD, json=resolution)
    assert client.post(review, headers=owner, json={"action": "confirm"}).status_code == 200
    assert client.post(review, headers=owner, json={"action": "reopen"}).status_code == 409
    assert not client.get(f"/complaints/{cid}", headers=owner).json()["can_review"]
