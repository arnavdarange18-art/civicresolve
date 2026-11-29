"""Transactional complaint storage for the deployed API."""
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime

import psycopg
from psycopg.types.json import Jsonb

from .video import ReportChanged


class PostgresStore:
    def __init__(self, url):
        self.url = url
        self.current = ContextVar("complaint_transaction", default=None)

    @contextmanager
    def connection(self):
        current = self.current.get()
        if current is not None:
            yield current
        else:
            with psycopg.connect(self.url, connect_timeout=15, prepare_threshold=None) as db:
                yield db

    @contextmanager
    def transaction(self):
        with self.connection() as db:
            # Serialize multi-step duplicate detection, complaint updates and sequence allocation.
            db.execute("SELECT pg_advisory_xact_lock(18567191)")
            token = self.current.set(db)
            try:
                yield db
            finally:
                self.current.reset(token)

    def expected_privileges(self, uid):
        with self.connection() as db:
            return db.execute("SELECT role, department FROM civic_role_checks WHERE uid=%s", (uid,)).fetchone()

    def record_privileges(self, uid, role, department):
        # This can only restrict signed Firebase claims. Persist before changing
        # Firebase so an interrupted remote update cannot preserve old access.
        with self.connection() as db:
            db.execute("""INSERT INTO civic_role_checks VALUES (%s,%s,%s) ON CONFLICT(uid)
                DO UPDATE SET role=excluded.role, department=excluded.department""", (uid, role, department))

    def allow_request(self, bucket, limit):
        with self.connection() as db:
            # One atomic counter per subject and operation, shared by all instances.
            db.execute("DELETE FROM civic_request_limits WHERE window_start < floor(extract(epoch from now())/60)::bigint - 60")
            row = db.execute("""INSERT INTO civic_request_limits AS r VALUES
                (%s, floor(extract(epoch from now())/60)::bigint, 1)
                ON CONFLICT (bucket) DO UPDATE SET window_start=excluded.window_start,
                    hits=CASE WHEN r.window_start=excluded.window_start THEN r.hits+1 ELSE 1 END
                WHERE r.window_start<>excluded.window_start OR r.hits < %s RETURNING hits""",
                (bucket, limit)).fetchone()
            return row is not None

    def new_id(self):
        with self.connection() as db:
            number = db.execute("""INSERT INTO civic_meta VALUES ('sequence','1')
                ON CONFLICT (key) DO UPDATE SET data=to_jsonb((civic_meta.data::text)::bigint+1)
                RETURNING data""").fetchone()[0]
            return f"CR-{datetime.now().year}-{number:06d}"

    def add(self, c):
        with self.connection() as db:
            db.execute("INSERT INTO civic_complaints VALUES (%s,%s)", (c["id"], Jsonb(c)))

    def get(self, cid):
        with self.connection() as db:
            row = db.execute("SELECT data FROM civic_complaints WHERE id=%s", (cid,)).fetchone()
            return row[0] if row else None

    def update(self, cid, patch):
        with self.connection() as db:
            return db.execute("UPDATE civic_complaints SET data=data || %s WHERE id=%s RETURNING data",
                              (Jsonb(patch), cid)).fetchone()[0]

    def save_submission(self, cid, values, video, prior_update=None):
        with self.transaction() as db:
            current = self.get(cid) if prior_update else {}
            if prior_update and (not current or current["updated_at"] != prior_update):
                raise ReportChanged()
            if video:
                self.check_video_capacity(db)
                db.execute("INSERT INTO civic_videos VALUES (%s,%s)", (video.id, video.data))
                values = {**values, "videos": {**current.get("videos", {}), video.id: video.reference()}}
            if prior_update:
                self.update(cid, values)
            else:
                self.add(values)

    def video_bytes(self, video_id, size):
        with self.connection() as db:
            return bytes(db.execute("SELECT data FROM civic_videos WHERE id=%s", (video_id,)).fetchone()[0])

    def _rows(self, suffix="", params=()):
        with self.connection() as db:
            return [row[0] for row in db.execute("SELECT data FROM civic_complaints " + suffix, params)]

    def all(self):
        return self._rows()

    def active(self):
        return self._rows("WHERE data->>'active'='true'")

    def nearby(self, cells, category):
        return self._rows("WHERE data->>'active'='true' AND data->>'category'=%s AND data#>>'{location,cell}'=ANY(%s)", (category, cells))

    def by_user(self, uid):
        return self._rows("WHERE data->'reporters' ? %s ORDER BY data->>'created_at' DESC", (uid,))

    def queue(self, department, limit=None):
        return self._rows("""WHERE data->>'active'='true' AND (%s::text IS NULL OR data->>'department'=%s)
            ORDER BY (data#>>'{priority,score}')::numeric DESC, data->>'due_at' LIMIT %s""", (department, department, limit))

    def _meta(self, key, default):
        with self.connection() as db:
            row = db.execute("SELECT data FROM civic_meta WHERE key=%s", (key,)).fetchone()
            return row[0] if row else default

    def _save(self, key, value):
        with self.connection() as db:
            db.execute("INSERT INTO civic_meta VALUES (%s,%s) ON CONFLICT(key) DO UPDATE SET data=excluded.data", (key, Jsonb(value)))

    def clusters(self):
        return self._meta("clusters", [])

    def save_clusters(self, value):
        self._save("clusters", value)

    def settings(self):
        return self._meta("settings", {})

    def save_settings(self, value):
        self._save("settings", value)

    def add_notify(self, cid, email):
        with self.connection() as db:
            db.execute("INSERT INTO civic_subscribers VALUES (%s,%s) ON CONFLICT DO NOTHING", (cid, email))

    def notify_emails(self, cid):
        with self.connection() as db:
            return [r[0] for r in db.execute("SELECT email FROM civic_subscribers WHERE id=%s", (cid,))]

    @staticmethod
    def check_video_capacity(db):
        if db.execute("SELECT pg_database_size(current_database()) >= 400000000").fetchone()[0]:
            from fastapi import HTTPException
            raise HTTPException(507, "Video storage is full. You can still submit a text complaint.")

    def stage_part(self, owner, upload_id, part, data):
        with self.transaction() as db:
            db.execute("DELETE FROM civic_upload_parts WHERE created_at < now() - interval '1 hour'")
            self.check_video_capacity(db)
            # At most one unfinished clip per user.
            db.execute("DELETE FROM civic_upload_parts WHERE owner_uid=%s AND upload_id<>%s", (owner, upload_id))
            db.execute("""INSERT INTO civic_upload_parts(owner_uid,upload_id,part,data) VALUES (%s,%s,%s,%s)
                ON CONFLICT(owner_uid,upload_id,part) DO UPDATE SET data=excluded.data""", (owner, upload_id, part, data))

    def take_parts(self, owner, upload_id, count):
        with self.connection() as db:
            rows = db.execute("""DELETE FROM civic_upload_parts WHERE owner_uid=%s AND upload_id=%s
                AND created_at > now() - interval '1 hour' RETURNING part,data""", (owner, upload_id)).fetchall()
            rows.sort()
            if [i for i, _ in rows] != list(range(count)):
                from fastapi import HTTPException
                raise HTTPException(409, "The video upload is incomplete. Please retry.")
            return b"".join(bytes(data) for _, data in rows)
