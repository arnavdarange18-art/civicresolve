"""Data access. MemoryStore (tests, DEV_MODE) and FirestoreStore (production) share one interface.

FirestoreStore has NOT been run against a real Firebase project in this repo's tests: run
`python -m scripts.smoke_firestore` (see README) once your project exists.
"""
import threading
from datetime import datetime, timezone
from .video import CHUNK_BYTES, ReportChanged, Video


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class MemoryStore:
    def __init__(self):
        self._c: dict[str, dict] = {}
        self._videos: dict[str, bytes] = {}
        self._clusters: list[dict] = []
        self._settings: dict = {}
        self._notify: dict[str, list[str]] = {}
        self._n = 0
        self._lock = threading.Lock()

    def new_id(self) -> str:
        with self._lock:
            self._n += 1
            return f"CR-{datetime.now().year}-{self._n:06d}"

    def add(self, c: dict) -> None:
        self._c[c["id"]] = c

    def save_submission(self, cid: str, values: dict, video: Video | None, prior_update: str | None = None):
        with self._lock:
            record = self._c[cid] if prior_update else values
            if prior_update and record["updated_at"] != prior_update:
                raise ReportChanged()
            record.update(values)
            if video:
                record.setdefault("videos", {})[video.id] = video.reference()
                self._videos[video.id] = video.data
            self._c[cid] = record

    def video_bytes(self, video_id, size):
        return self._videos[video_id]

    def get(self, cid: str):
        return self._c.get(cid)

    def update(self, cid: str, patch: dict) -> dict:
        self._c[cid].update(patch)
        return self._c[cid]

    def nearby(self, cells: list[str], category: str) -> list[dict]:
        return [c for c in self._c.values() if c["active"] and c["category"] == category and c["location"]["cell"] in cells]

    def by_user(self, uid: str) -> list[dict]:
        return sorted((c for c in self._c.values() if uid in c["reporters"]), key=lambda c: c["created_at"], reverse=True)

    def queue(self, department: str | None, limit: int | None = None) -> list[dict]:
        rows = [c for c in self._c.values() if c["active"] and (not department or c["department"] == department)]
        return sorted(rows, key=lambda c: (-c["priority"]["score"], c["due_at"]))[:limit]

    def active(self) -> list[dict]:
        return [c for c in self._c.values() if c["active"]]

    def all(self) -> list[dict]:
        return list(self._c.values())

    def save_clusters(self, clusters: list[dict]) -> None:
        self._clusters = clusters

    def clusters(self) -> list[dict]:
        return self._clusters

    def settings(self) -> dict:
        return dict(self._settings)

    def add_notify(self, cid: str, email: str) -> None:
        """Kept apart from the complaint so staff reading complaints never see citizens' emails."""
        if email not in self._notify.setdefault(cid, []):
            self._notify[cid].append(email)

    def notify_emails(self, cid: str) -> list[str]:
        return list(self._notify.get(cid, []))

    def save_settings(self, s: dict) -> None:
        self._settings = dict(s)


class FirestoreStore:
    def __init__(self, credentials_json: str = ""):
        import json

        import firebase_admin
        from firebase_admin import credentials, firestore

        if not firebase_admin._apps:
            cred = credentials.Certificate(json.loads(credentials_json)) if credentials_json else credentials.ApplicationDefault()
            firebase_admin.initialize_app(cred)
        self.db = firestore.client()
        self._fs = firestore

    def new_id(self) -> str:
        ref = self.db.collection("counters").document("complaints")

        @self._fs.transactional
        def bump(tx):
            snap = ref.get(transaction=tx)
            n = (snap.to_dict() or {}).get("n", 0) + 1
            tx.set(ref, {"n": n})
            return n

        return f"CR-{datetime.now().year}-{bump(self.db.transaction()):06d}"

    def add(self, c: dict) -> None:
        self.db.collection("complaints").document(c["id"]).set(c)

    def save_submission(self, cid: str, values: dict, video: Video | None, prior_update: str | None = None):
        # One commit publishes both the case mutation and every part of its clip.
        from google.api_core.exceptions import FailedPrecondition

        batch = self.db.batch()
        case = self.db.collection("complaints").document(cid)
        if prior_update:
            snap = case.get()
            if not snap.exists or snap.get("updated_at") != prior_update:
                raise ReportChanged()
            patch = dict(values)
            if video:
                patch[f"videos.{video.id}"] = video.reference()
            batch.update(case, patch, option=self.db.write_option(last_update_time=snap.update_time))
        else:
            batch.set(case, {**values, "videos": {video.id: video.reference()}})
        if video:
            chunks = self.db.collection("private_video_chunks")
            for index, offset in enumerate(range(0, len(video.data), CHUNK_BYTES)):
                batch.set(chunks.document(f"{video.id}_{index}"), {"data": video.data[offset:offset + CHUNK_BYTES]})
        try:
            batch.commit()
        except FailedPrecondition as exc:
            raise ReportChanged() from exc

    def video_bytes(self, video_id, size):
        count = (size + CHUNK_BYTES - 1) // CHUNK_BYTES
        col = self.db.collection("private_video_chunks")
        refs = [col.document(f"{video_id}_{i}") for i in range(count)]
        data = {snap.id: snap.get("data") for snap in self.db.get_all(refs)}
        return b"".join(data[ref.id] for ref in refs)

    def get(self, cid: str):
        d = self.db.collection("complaints").document(cid).get()
        return d.to_dict() if d.exists else None

    def update(self, cid: str, patch: dict) -> dict:
        ref = self.db.collection("complaints").document(cid)
        ref.update(patch)
        return ref.get().to_dict()

    def nearby(self, cells: list[str], category: str) -> list[dict]:
        q = self.db.collection("complaints").where("active", "==", True).where("location.cell", "in", cells)
        return [d.to_dict() for d in q.stream() if d.to_dict()["category"] == category]

    def by_user(self, uid: str) -> list[dict]:
        q = self.db.collection("complaints").where("reporters", "array_contains", uid)
        return sorted((d.to_dict() for d in q.stream()), key=lambda c: c["created_at"], reverse=True)

    def queue(self, department: str | None, limit: int | None = None) -> list[dict]:
        q = self.db.collection("complaints").where("active", "==", True)
        if department:
            q = q.where("department", "==", department)
        rows = [d.to_dict() for d in q.stream()]
        return sorted(rows, key=lambda c: (-c["priority"]["score"], c["due_at"]))[:limit]

    def active(self) -> list[dict]:
        return [d.to_dict() for d in self.db.collection("complaints").where("active", "==", True).stream()]

    def all(self) -> list[dict]:
        return [d.to_dict() for d in self.db.collection("complaints").stream()]

    def save_clusters(self, clusters: list[dict]) -> None:
        col = self.db.collection("clusters")
        for d in col.stream():
            d.reference.delete()
        for c in clusters:
            col.document(c["id"]).set(c)

    def clusters(self) -> list[dict]:
        return [d.to_dict() for d in self.db.collection("clusters").stream()]

    def settings(self) -> dict:
        d = self.db.collection("settings").document("app").get()
        return d.to_dict() or {} if d.exists else {}

    def save_settings(self, s: dict) -> None:
        self.db.collection("settings").document("app").set(s)

    def add_notify(self, cid: str, email: str) -> None:
        ref = self.db.collection("notify").document(cid)
        d = ref.get()
        emails = (d.to_dict() or {}).get("emails", []) if d.exists else []
        if email not in emails:
            ref.set({"emails": emails + [email]})

    def notify_emails(self, cid: str) -> list[str]:
        d = self.db.collection("notify").document(cid).get()
        return (d.to_dict() or {}).get("emails", []) if d.exists else []
