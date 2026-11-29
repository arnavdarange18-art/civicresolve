"""CivicResolve AI backend. Run:  DEV_MODE=1 uvicorn app.main:app --reload"""
import hashlib
import hmac
import json
import math
import os
from dataclasses import replace
from functools import wraps
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, ValidationError
from starlette.concurrency import run_in_threadpool

from .photo import clean_photo
from . import notify
from . import priority as pr
from .auth import Principal, current_user, staff_user, token_user
from .config import ALLOWED_ORIGINS, DEV_MODE, DUPLICATE_RADIUS_M, FIREBASE_CREDENTIALS, FIREBASE_PROJECT_ID, JOB_KEY, LOCAL_AUTH
from .firebase_officers import directory_token
from .geo import cell_key, haversine_m, neighbour_cells
from .ml import BASE_SEVERITY, META, analyze, cosine
from .civic_text import duration_days
from .local_store import LocalStore
from .store import FirestoreStore, MemoryStore, now_iso
from .video import ReportChanged, Video, inspect_video, read_upload

postgres_url = os.getenv("DATABASE_URL") if not DEV_MODE else None
if DEV_MODE or postgres_url:
    local_path = os.environ.get("CIVIC_LOCAL_DB")
    if postgres_url:
        from .postgres_store import PostgresStore
        store = PostgresStore(postgres_url)
        if not FIREBASE_PROJECT_ID:
            raise RuntimeError("Firebase project ID required for production")
    else:
        store = LocalStore(local_path) if local_path else MemoryStore()
    if FIREBASE_PROJECT_ID:
        import firebase_admin
        import google.auth
        from firebase_admin import credentials
        from google.auth.credentials import AnonymousCredentials
        from google.auth.exceptions import DefaultCredentialsError

        if os.getenv("FIREBASE_AUTH_EMULATOR_HOST") and not FIREBASE_PROJECT_ID.startswith("demo-"):
            raise RuntimeError("Use a demo- project ID for the Auth emulator")
        if FIREBASE_CREDENTIALS:
            cred = credentials.Certificate(json.loads(FIREBASE_CREDENTIALS))
            if cred.project_id != FIREBASE_PROJECT_ID:
                raise RuntimeError("Firebase server and web credentials must use the same project.")
        else:
            try:
                cred, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/identitytoolkit"])
            except DefaultCredentialsError:
                cred = AnonymousCredentials()
        firebase_admin.initialize_app(cred, {"projectId": FIREBASE_PROJECT_ID})
else:
    store = FirestoreStore(FIREBASE_CREDENTIALS)


def local_write(handler):
    """Commit all parts of a local mutation together."""
    @wraps(handler)
    def wrapped(*args, **kwargs):
        if postgres_url or isinstance(store, LocalStore):
            with store.transaction():
                return handler(*args, **kwargs)
        return handler(*args, **kwargs)
    return wrapped


app = FastAPI(title="CivicResolve AI", version=META["version"])
identity_namespace = f"firebase:{FIREBASE_PROJECT_ID}" if FIREBASE_PROJECT_ID else "local"


def portal_user(user: Principal = Depends(token_user)):
    if postgres_url and user.role in ("admin", "staff"):
        expected = store.expected_privileges(user.uid)
        if expected is not None and expected != (user.role, user.department):
            raise HTTPException(401, "Refresh your sign-in to update your permissions.")
    if LOCAL_AUTH and isinstance(store, LocalStore) and user.role != "admin":
        department = store.officer_department(identity_namespace, user.uid)
        if department:
            return replace(user, role="staff", department=department)
    return user


if DEV_MODE or postgres_url:
    app.dependency_overrides[current_user] = portal_user


@app.get("/me/access")
def my_access(response: Response, identity: Principal = Depends(token_user), user: Principal = Depends(current_user)):
    response.headers["Cache-Control"] = "no-store"
    if LOCAL_AUTH and isinstance(store, LocalStore):
        # The standalone demo has its own directory. Firebase accounts use Auth custom claims.
        email = identity.email if identity.email_verified else None
        store.remember_user(identity_namespace, identity, email)
    return {"role": user.role, "department": user.department}


class OfficerAssignment(BaseModel):
    uid: str = Field(min_length=1, max_length=128)
    department: str = Field(min_length=1, max_length=100)


@app.get("/admin/officers/candidates")
def officer_candidates(user: Principal = Depends(staff_user), access_token: str | None = Depends(directory_token)):
    if user.role != "admin":
        raise HTTPException(403, "admin only")
    if not LOCAL_AUTH:
        from . import firebase_officers
        with firebase_officers.directory(access_token) as directory:
            return firebase_officers.candidates(directory)
    if not isinstance(store, LocalStore):
        raise HTTPException(404, "Local directory unavailable")
    return store.officer_candidates(identity_namespace)


@app.put("/admin/officers")
def assign_officer(body: OfficerAssignment, user: Principal = Depends(staff_user), access_token: str | None = Depends(directory_token)):
    if user.role != "admin":
        raise HTTPException(403, "admin only")
    if body.department not in META["department_by_category"].values():
        raise HTTPException(422, "Choose a valid department.")
    if body.uid == user.uid:
        raise HTTPException(409, "Choose a different user.")
    if not LOCAL_AUTH:
        from . import firebase_officers
        with firebase_officers.directory(access_token) as directory:
            firebase_officers.assign(directory, body.uid, body.department, store.record_privileges if postgres_url else None)
        return {"uid": body.uid, "department": body.department}
    if not isinstance(store, LocalStore):
        raise HTTPException(404, "Local directory unavailable")
    if not store.assign_officer(identity_namespace, body.uid, body.department):
        raise HTTPException(409, "Choose an eligible user who has signed in to this portal.")
    return {"uid": body.uid, "department": body.department}

if LOCAL_AUTH:
    from .local_accounts import router as local_auth_router
    app.include_router(local_auth_router)

pr.set_overrides(store.settings().get("sla", {}))
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["*"], allow_headers=["*"])

ESCALATION_CHAIN = ["Assigned officer", "Executive Engineer", "Chief Engineer", "Commissioner's office"]
ESCALATION_STEP_H = 24


class PreviewIn(BaseModel):
    category: str | None = None
    text: str = Field(min_length=3, max_length=2000)
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


PHOTO_MAX_CHARS = 350_000   # a Firestore document may hold 1 MiB; the browser shrinks photos to about 100-200 KB first


class CreateIn(PreviewIn):
    photo: str | None = Field(default=None, max_length=PHOTO_MAX_CHARS)
    label: str | None = Field(default=None, max_length=200)
    join_id: str | None = None


class StatusIn(BaseModel):
    status: Literal["assigned", "in_progress", "resolved"]
    note: str | None = Field(default=None, max_length=1000)
    assignee: str | None = Field(default=None, max_length=100)


def _find_matches(ai: dict, lat: float, lng: float) -> list[dict]:
    """Same category, within the radius, text similar enough. The citizen confirms, nothing is merged silently."""
    out = []
    for c in store.nearby(neighbour_cells(lat, lng), ai["category"]):
        d = haversine_m(lat, lng, c["location"]["lat"], c["location"]["lng"])
        sim = cosine(ai["embedding"], c["embedding"])
        if d <= DUPLICATE_RADIUS_M and sim >= META["duplicate_similarity_threshold"]:
            out.append({"id": c["id"], "similarity": round(sim, 2), "subcategory": c["subcategory"],
                        "reports": c["reports"], "status": c["status"]})
    return sorted(out, key=lambda m: -m["similarity"])


def _analysis(text: str, lat: float, lng: float, category: str | None = None) -> dict:
    ai = analyze(text)
    if category:
        if category not in META["department_by_category"]:
            raise HTTPException(422, "unknown category")
        if category != ai["category"]:
            ai.update(category=category, subcategory=META["subcategories"][category][0],
                      department=META["department_by_category"][category], severity=BASE_SEVERITY[category])
        ai["needs_review"] = False
    matches = _find_matches(ai, lat, lng)
    reports = 1
    p = pr.compute(text, ai["severity"], ai["duration_days"], reports)
    return {"ai": ai, "matches": matches, "priority": p, "sla_hours": pr.sla_hours(ai["category"], p["safety"])}


def _public_ai(a: dict) -> dict:
    ai = a["ai"]
    return {"language": ai["language"], "category": ai["category"], "subcategory": ai["subcategory"], "department": ai["department"],
            "confidence": round(ai["confidence"], 3), "needs_review": ai["needs_review"], "top3": ai["top3"],
            "priority": a["priority"], "sla_hours": a["sla_hours"], "duplicates": a["matches"], "model_version": ai["model_version"]}


def _summary(c: dict) -> dict:
    return {"id": c["id"], "category": c["category"], "subcategory": c["subcategory"], "department": c["department"],
            "priority": {"score": c["priority"]["score"], "label": c["priority"]["label"]}, "status": c["status"],
            "escalation_level": c["escalation_level"], "due_at": c["due_at"], "created_at": c["created_at"],
            "reports": c["reports"], "needs_review": c["needs_review"], "assignee": c.get("assignee")}


def _public_view(c: dict) -> dict:
    """What anyone with the ID may see: no text, no user ids, coarse location."""
    d = _summary(c)
    d["assignee"] = None
    d["timeline"] = [{"status": e["status"], "at": e["at"],
                      "by": e["by"] if e["by"] in ("system", "reporter") else "officer",
                      "note": None} for e in c["timeline"]]
    d["escalation_chain"] = ESCALATION_CHAIN
    return d


def _tell(cid: str, event: str, note: str | None = None) -> None:
    subject, body = notify.compose(cid, event, note)
    for to in store.notify_emails(cid):
        notify.send(to, subject, body)


def _event(status: str, note: str | None = None, by: str = "system") -> dict:
    return {"status": status, "at": now_iso(), "by": by, "note": note}


@app.get("/health")
def health():
    return {"ok": True, "model": META["version"], "dev": DEV_MODE}


def enforce_quota(action, subject, limit):
    if postgres_url:
        bucket = action + ":" + hashlib.sha256(subject.encode()).hexdigest()
        if not store.allow_request(bucket, limit):
            raise HTTPException(429, "Please wait a minute and try again.", headers={"Retry-After": "60"})


def submitter(user: Principal = Depends(current_user)):
    enforce_quota("submit", user.uid, 10)
    return user


def uploader(user: Principal = Depends(current_user)):
    enforce_quota("upload", user.uid, 40)
    return user


@app.post("/complaints/preview")
def preview(body: PreviewIn, request: Request):
    """What the AI understood, before the citizen submits. Public so it works before sign-in; stores nothing."""
    address = request.client.host if request.client else "unknown"
    if os.getenv("VERCEL") == "1":
        address = request.headers.get("x-vercel-forwarded-for", address).split(",")[0].strip()
    enforce_quota("preview", address, 60)
    result = _public_ai(_analysis(body.text, body.lat, body.lng, body.category))
    if request.headers.get("authorization"):
        token_user(request.headers["authorization"])
    else:
        result["duplicates"] = []
    return result


@app.post("/complaints", status_code=201)
def create(body: CreateIn, user: Principal = Depends(submitter)):
    return save_report(body, user)


@app.post("/complaints/with-video", status_code=201)
async def create_with_video(request: Request, user: Principal = Depends(submitter)):
    report, data = await read_upload(request)
    try:
        body = CreateIn.model_validate_json(report)
    except ValidationError as exc:
        raise HTTPException(422, "Check the complaint details and location.") from exc
    video = await run_in_threadpool(inspect_video, data, user.uid)
    return await run_in_threadpool(save_report, body, user, video)


if postgres_url:
    @app.put("/video-uploads/{upload_id}/{part}")
    async def upload_part(upload_id: UUID, part: int, request: Request, user: Principal = Depends(uploader)):
        if not 0 <= part < 4:
            raise HTTPException(422, "Invalid video part")
        data = bytearray()
        async for chunk in request.stream():
            if len(data) + len(chunk) > 2 * 1024 * 1024:
                raise HTTPException(413, "Video part exceeds 2 MiB")
            data.extend(chunk)
        if not data:
            raise HTTPException(422, "Empty video part")
        await run_in_threadpool(store.stage_part, user.uid, upload_id, part, bytes(data))
        return {"ok": True}

    @app.post("/video-uploads/{upload_id}/submit", status_code=201)
    @local_write
    def finish_video(upload_id: UUID, body: CreateIn, parts: int = Query(ge=1, le=4), user: Principal = Depends(submitter)):
        clip = inspect_video(store.take_parts(user.uid, upload_id, parts), user.uid)
        return save_report(body, user, clip)


@local_write
def save_report(body: CreateIn, user: Principal, video: Video | None = None):
    if body.join_id:
        c = store.get(body.join_id)
        if not c or not c["active"]:
            raise HTTPException(404, "complaint to join not found or already closed")
        prior_update = c["updated_at"]
        if user.uid in c["reporters"]:
            raise HTTPException(409, "you already reported this")
        matches = _analysis(body.text, body.lat, body.lng, body.category)["matches"]
        if not any(m["id"] == body.join_id for m in matches):
            raise HTTPException(409, "this complaint no longer matches your report")
        reports = c["reports"] + 1
        p = pr.compute(c["text"], c["priority"]["parts"]["severity"], duration_days(c["text"]), reports)
        patch = {"reporters": c["reporters"] + [user.uid], "reports": reports, "priority": p,
                 "timeline": [*c["timeline"], _event("joined", "Another neighbour reported the same issue")], "updated_at": now_iso()}
        try:
            store.save_submission(c["id"], patch, video, prior_update)
        except ReportChanged as exc:
            raise HTTPException(409, "The complaint changed. Refresh the match and try again.") from exc
        if user.email:
            store.add_notify(c["id"], user.email)
        return {"id": c["id"], "joined": True}

    a = _analysis(body.text, body.lat, body.lng, body.category)
    ai, p = a["ai"], a["priority"]
    photo = clean_photo(body.photo) if body.photo is not None else None
    chosen = body.category
    now = datetime.now(timezone.utc)
    c = {
        "id": store.new_id(), "reporters": [user.uid], "text": body.text, "language": ai["language"],
        "category": ai["category"], "subcategory": ai["subcategory"], "department": ai["department"],
        "confidence": round(ai["confidence"], 3), "needs_review": ai["needs_review"], "model_version": ai["model_version"],
        "priority": p, "sla_hours": a["sla_hours"], "due_at": (now + timedelta(hours=a["sla_hours"])).isoformat(),
        "status": "received", "escalation_level": 0, "active": True, "reports": 1, "assignee": None,
        "location": {"lat": body.lat, "lng": body.lng, "cell": cell_key(body.lat, body.lng), "label": body.label},
        "photo": photo, "embedding": ai["embedding"], "created_at": now.isoformat(), "updated_at": now.isoformat(),
        "timeline": [_event("received"), _event("classified", f"{ai['category']} / {ai['subcategory']}, confidence {ai['confidence']:.2f}"
                                                 + (", category chosen by the citizen" if chosen else ""))],
    }
    if video:
        store.save_submission(c["id"], c, video)
    else:
        store.add(c)
    if user.email:
        store.add_notify(c["id"], user.email)
        _tell(c["id"], "received")
    return {"id": c["id"], "joined": False, "priority": p["label"], "due_at": c["due_at"]}


@app.get("/track/{cid}")
def track(cid: str):
    c = store.get(cid)
    if not c:
        raise HTTPException(404, "no complaint with that ID")
    return _public_view(c)


def private_case(cid: str, user: Principal = Depends(current_user)):
    c = store.get(cid)
    if not c:
        raise HTTPException(404, "no complaint with that ID")
    if user.uid not in c["reporters"] and user.role != "admin" and not (user.role == "staff" and user.department == c["department"]):
        raise HTTPException(403, "not your complaint")
    return c


def visible_videos(c, user):
    officer = user.role == "admin" or (user.role == "staff" and user.department == c["department"])
    return {key: ref for key, ref in c.get("videos", {}).items() if officer or ref["owner"] == user.uid}


@app.get("/complaints/{cid}/videos/{video_id}")
def complaint_video(video_id: str, part: int | None = Query(default=None, ge=0, le=3), c: dict = Depends(private_case), user: Principal = Depends(current_user)):
    ref = visible_videos(c, user).get(video_id)
    if not ref:
        raise HTTPException(404, "No such video")
    data = store.video_bytes(video_id, ref["size"])
    if part is not None:
        start = part * 2 * 1024 * 1024
        data = data[start:start + 2 * 1024 * 1024]
    return Response(data, media_type=ref["mime"],
                    headers={"Cache-Control": "private, no-store", "X-Video-Size": str(ref["size"]), "X-Content-Type-Options": "nosniff"})


@app.get("/complaints/{cid}")
def mine(cid: str, user: Principal = Depends(current_user), c: dict = Depends(private_case)):
    return {**_public_view(c), "timeline": c["timeline"], "location": c["location"], "assignee": c.get("assignee"),
            "videos": list(visible_videos(c, user)),
            "can_review": user.uid in c["reporters"] and c["status"] == "resolved" and not c.get("confirmed"),
            "text": c["text"], "language": c["language"], "confidence": c["confidence"], "photo": c.get("photo")}


class ReviewIn(BaseModel):
    action: Literal["confirm", "reopen"]


@app.post("/complaints/{cid}/review")
@local_write
def review_resolution(cid: str, body: ReviewIn, user: Principal = Depends(current_user)):
    c = store.get(cid)
    if not c:
        raise HTTPException(404, "no complaint with that ID")
    if user.uid not in c["reporters"]:
        raise HTTPException(403, "only a reporter can review the fix")
    if c["status"] != "resolved" or c.get("confirmed"):
        raise HTTPException(409, "this fix has already been reviewed")
    confirmed = body.action == "confirm"
    patch = {"confirmed": confirmed, "updated_at": now_iso(), "timeline": [
        *c["timeline"], _event("confirmed" if confirmed else "reopened", by="reporter")
    ]}
    if not confirmed:
        hours = pr.sla_hours(c["category"], c["priority"]["safety"])
        patch.update(active=True, status="in_progress", escalation_level=0, sla_hours=hours,
                     due_at=(datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat())
    return _summary(store.update(cid, patch))


@app.get("/me/complaints")
def my_complaints(user: Principal = Depends(current_user)):
    return [_summary(c) for c in store.by_user(user.uid)]


@app.get("/staff/queue")
def staff_queue(department: str | None = Query(default=None), user: Principal = Depends(staff_user)):
    dept = department if user.role == "admin" else user.department
    now = datetime.now(timezone.utc)
    rows = []
    for c in store.queue(dept):
        s = _summary(c)
        s["hours_left"] = round((datetime.fromisoformat(c["due_at"]) - now).total_seconds() / 3600, 1)
        s["location"] = {"lat": c["location"]["lat"], "lng": c["location"]["lng"], "label": c["location"].get("label")}
        rows.append(s)
    return rows


@app.patch("/staff/complaints/{cid}/status")
@local_write
def set_status(cid: str, body: StatusIn, user: Principal = Depends(staff_user)):
    c = store.get(cid)
    if not c:
        raise HTTPException(404, "no complaint with that ID")
    if user.role == "staff" and user.department and c["department"] != user.department:
        raise HTTPException(403, "this complaint belongs to another department")
    if not c["active"]:
        raise HTTPException(409, "this complaint is already closed")
    if body.status == "resolved" and not (body.note or "").strip():
        raise HTTPException(422, "a resolution note is required")
    c["timeline"].append(_event(body.status, body.note, by=user.uid))
    patch = {"status": body.status, "timeline": c["timeline"], "updated_at": now_iso(), "active": body.status != "resolved"}
    if body.assignee:
        patch["assignee"] = body.assignee
    out = _summary(store.update(cid, patch))
    _tell(cid, body.status, body.note)
    return out


class ReassignIn(BaseModel):
    category: str
    note: str | None = Field(default=None, max_length=500)


@app.patch("/staff/complaints/{cid}/reassign")
@local_write
def reassign(cid: str, body: ReassignIn, user: Principal = Depends(staff_user)):
    """The AI picked the wrong department: move it. The clock restarts for the new department."""
    c = store.get(cid)
    if not c:
        raise HTTPException(404, "no complaint with that ID")
    if user.role == "staff" and user.department and c["department"] != user.department:
        raise HTTPException(403, "this complaint belongs to another department")
    if body.category not in META["department_by_category"]:
        raise HTTPException(422, "unknown category")
    if not c["active"]:
        raise HTTPException(409, "this complaint is already closed")
    if body.category == c["category"]:
        raise HTTPException(422, "it is already in that category")
    hours = pr.sla_hours(body.category, c["priority"]["safety"])
    dept = META["department_by_category"][body.category]
    c["timeline"].append(_event("reassigned", f"{c['department']} to {dept}" + (f": {body.note}" if body.note else ""), by=user.uid))
    out = store.update(cid, {
        "category": body.category, "subcategory": META["subcategories"][body.category][0], "department": dept,
        "needs_review": False, "status": "received", "assignee": None, "escalation_level": 0, "sla_hours": hours,
        "due_at": (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat(), "timeline": c["timeline"], "updated_at": now_iso(),
    })
    _tell(cid, "reassigned")
    return _summary(out)


@app.get("/public/hotspots")
def public_hotspots():
    """Where problems repeat, for everyone. Coarse on purpose: about 100 m precision, counts only, no complaint ids."""
    return [{"category": c["category"], "lat": round(c["lat"], 3), "lng": round(c["lng"], 3), "count": c["count"],
             "radius_m": max(100, 50 * round(c["radius_m"] / 50))} for c in store.clusters()]


@app.get("/public/stats")
def public_stats():
    """Open-data numbers: counts only, no complaint text, no user ids, no locations."""
    now = datetime.now(timezone.utc)
    depts: dict[str, dict] = {}
    for c in store.all():
        d = depts.setdefault(c["department"], {"department": c["department"], "total": 0, "resolved": 0, "on_time": 0, "open": 0, "overdue": 0})
        d["total"] += 1
        due = datetime.fromisoformat(c["due_at"])
        if c["status"] == "resolved":
            d["resolved"] += 1
            done = next((e["at"] for e in reversed(c["timeline"]) if e["status"] == "resolved"), c["updated_at"])
            d["on_time"] += datetime.fromisoformat(done) <= due
        else:
            d["open"] += 1
            d["overdue"] += now > due
    rows = sorted(depts.values(), key=lambda d: -d["total"])
    for d in rows:
        d["on_time_rate"] = round(100 * d["on_time"] / d["resolved"]) if d["resolved"] else None
    tot = {k: sum(d[k] for d in rows) for k in ("total", "resolved", "on_time", "open", "overdue")}
    return {"totals": {**tot, "on_time_rate": round(100 * tot["on_time"] / tot["resolved"]) if tot["resolved"] else None}, "departments": rows}


def _scope(user: Principal, department: str | None) -> list[dict]:
    dept = department if user.role == "admin" else user.department
    return [c for c in store.all() if not dept or c["department"] == dept]


@app.get("/staff/analytics")
def analytics(department: str | None = Query(default=None), user: Principal = Depends(staff_user)):
    """Charts for the officer console. Staff see their department, admins see everything (or one department)."""
    now = datetime.now(timezone.utc)
    rows = _scope(user, department)
    by_status: dict[str, int] = {}
    by_label: dict[str, int] = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    by_cat: dict[str, dict] = {}
    by_lang: dict[str, int] = {}
    hours: list[float] = []
    days = [(now - timedelta(days=i)).date().isoformat() for i in range(13, -1, -1)]
    daily = {d: {"date": d, "received": 0, "resolved": 0} for d in days}
    for c in rows:
        by_status[c["status"]] = by_status.get(c["status"], 0) + 1
        by_label[c["priority"]["label"]] = by_label.get(c["priority"]["label"], 0) + 1
        by_lang[c["language"]] = by_lang.get(c["language"], 0) + 1
        k = by_cat.setdefault(c["category"], {"category": c["category"], "total": 0, "open": 0, "resolved": 0, "overdue": 0})
        k["total"] += 1
        created = datetime.fromisoformat(c["created_at"])
        if created.date().isoformat() in daily:
            daily[created.date().isoformat()]["received"] += 1
        if c["status"] == "resolved":
            k["resolved"] += 1
            done = next((e["at"] for e in reversed(c["timeline"]) if e["status"] == "resolved"), c["updated_at"])
            dt = datetime.fromisoformat(done)
            hours.append((dt - created).total_seconds() / 3600)
            if dt.date().isoformat() in daily:
                daily[dt.date().isoformat()]["resolved"] += 1
        else:
            k["open"] += 1
            k["overdue"] += now > datetime.fromisoformat(c["due_at"])
    open_rows = [c for c in rows if c["status"] != "resolved"]
    return {
        "total": len(rows), "open": len(open_rows), "resolved": len(rows) - len(open_rows),
        "escalated": sum(c["escalation_level"] > 0 for c in open_rows), "needs_review": sum(c["needs_review"] for c in open_rows),
        "safety": sum(c["priority"]["safety"] for c in open_rows),
        "avg_resolution_hours": round(sum(hours) / len(hours), 1) if hours else None,
        "by_status": by_status, "by_priority": by_label, "by_language": by_lang,
        "by_category": sorted(by_cat.values(), key=lambda k: -k["total"]), "daily": list(daily.values()),
    }


class SlaIn(BaseModel):
    hours: dict[str, int]


@app.get("/admin/sla")
def get_sla(user: Principal = Depends(staff_user)):
    if user.role != "admin":
        raise HTTPException(403, "admin only")
    return {"defaults": pr.SLA_HOURS, "effective": pr.effective_sla(), "safety_hours": pr.SAFETY_SLA_HOURS}


@app.put("/admin/sla")
@local_write
def put_sla(body: SlaIn, user: Principal = Depends(staff_user)):
    """Change how many hours each category gets before escalation. Applies to complaints filed afterwards."""
    if user.role != "admin":
        raise HTTPException(403, "admin only")
    for cat, h in body.hours.items():
        if cat not in META["department_by_category"]:
            raise HTTPException(422, f"unknown category: {cat}")
        if not 1 <= h <= 720:
            raise HTTPException(422, "hours must be between 1 and 720")
    st = store.settings()
    st["sla"] = {**st.get("sla", {}), **body.hours}
    store.save_settings(st)
    pr.set_overrides(st["sla"])
    return {"effective": pr.effective_sla()}


class RoleIn(BaseModel):
    email: str = Field(max_length=200)
    role: Literal["citizen", "staff", "admin"]
    department: str | None = Field(default=None, max_length=100)


@app.post("/admin/roles")
def set_role(body: RoleIn, user: Principal = Depends(staff_user), access_token: str | None = Depends(directory_token)):
    """Give a signed-up person the staff or admin role. They must sign out and in again to pick it up."""
    if user.role != "admin":
        raise HTTPException(403, "admin only")
    if body.role == "staff" and body.department not in set(META["department_by_category"].values()):
        raise HTTPException(422, "staff need one of the known departments")
    if DEV_MODE:
        raise HTTPException(400, "roles come from dev sign-in while DEV_MODE=1")
    from firebase_admin import auth

    from .firebase_officers import directory
    with directory(access_token) as admin_app:
        target = auth.get_user_by_email(body.email, app=admin_app)
        if target.uid == user.uid and body.role != "admin":
            raise HTTPException(409, "Use another administrator to change your own role.")
        claims = {**(target.custom_claims or {}), "role": body.role}
        if body.role == "staff":
            claims["department"] = body.department
        else:
            claims.pop("department", None)
        if postgres_url:
            store.record_privileges(target.uid, body.role, claims.get("department"))
        if claims != (target.custom_claims or {}):
            auth.set_custom_user_claims(target.uid, claims, app=admin_app)
            if (target.custom_claims or {}).get("role") in ("admin", "staff"):
                auth.revoke_refresh_tokens(target.uid, app=admin_app)
    return {"ok": True, "uid": target.uid}


@app.get("/categories")
def categories():
    """Category to department, for the reassign form."""
    return META["department_by_category"]


@app.get("/departments")
def departments(user: Principal = Depends(staff_user)):
    return sorted(set(META["department_by_category"].values()))


@app.get("/staff/clusters")
def clusters(user: Principal = Depends(staff_user)):
    rows = store.clusters()
    if user.role == "admin":
        return rows
    allowed = {c["id"] for c in store.queue(user.department)}
    return [row for row in rows if row.get("complaint_ids") and allowed.issuperset(row["complaint_ids"])]


def _job_auth(x_job_key: str = Header(default="")):
    if not JOB_KEY or not hmac.compare_digest(x_job_key, JOB_KEY):
        raise HTTPException(401, "bad job key")


@app.post("/jobs/escalate", dependencies=[Depends(_job_auth)])
@local_write
def job_escalate():
    """Run every 30 min. Level 1 at the deadline, then one more level every 24 h, up to level 3."""
    now = datetime.now(timezone.utc)
    moved = 0
    for c in store.active():
        late_h = (now - datetime.fromisoformat(c["due_at"])).total_seconds() / 3600
        level = 0 if late_h < 0 else min(3, 1 + int(late_h // ESCALATION_STEP_H))
        if level > c["escalation_level"]:
            c["timeline"].append(_event("escalated", f"Escalated to {ESCALATION_CHAIN[level]}"))
            store.update(c["id"], {"escalation_level": level, "timeline": c["timeline"], "updated_at": now_iso()})
            _tell(c["id"], "escalated", f"Now with: {ESCALATION_CHAIN[level]}")
            moved += 1
    return {"escalated": moved}


@app.post("/jobs/cluster", dependencies=[Depends(_job_auth)])
@local_write
def job_cluster(radius_m: int = 150, min_reports: int = 4):
    """Run hourly. DBSCAN per category on the active complaints; results feed the hotspot map."""
    from sklearn.cluster import DBSCAN

    by_cat: dict[str, list[dict]] = {}
    for c in store.active():
        by_cat.setdefault(c["category"], []).append(c)
    out, n = [], 0
    for cat, rows in by_cat.items():
        if len(rows) < min_reports:
            continue
        pts = np.radians([[r["location"]["lat"], r["location"]["lng"]] for r in rows])
        labels = DBSCAN(eps=radius_m / 6371000.0, min_samples=min_reports, metric="haversine", algorithm="ball_tree").fit_predict(pts)
        for lab in sorted(set(labels) - {-1}):
            members = [r for r, l in zip(rows, labels) if l == lab]
            lat = sum(m["location"]["lat"] for m in members) / len(members)
            lng = sum(m["location"]["lng"] for m in members) / len(members)
            n += 1
            out.append({"id": f"CL-{n:04d}", "category": cat, "lat": lat, "lng": lng, "count": len(members),
                        "reports": sum(m["reports"] for m in members),
                        "radius_m": round(max(haversine_m(lat, lng, m["location"]["lat"], m["location"]["lng"]) for m in members)),
                        "avg_priority": round(sum(m["priority"]["score"] for m in members) / len(members)),
                        "complaint_ids": [m["id"] for m in members], "updated_at": now_iso()})
    store.save_clusters(out)
    return {"clusters": len(out)}
