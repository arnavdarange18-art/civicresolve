"""SQLite storage for the single-process local server."""
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from threading import RLock


class LocalStore:
    def __init__(self, path):
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.lock = RLock()
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS complaints (id TEXT PRIMARY KEY, data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, data TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS subscribers (id TEXT, email TEXT, PRIMARY KEY (id, email));
            CREATE TABLE IF NOT EXISTS videos (id TEXT PRIMARY KEY, data BLOB NOT NULL);
            CREATE TABLE IF NOT EXISTS portal_users (
                project TEXT, uid TEXT, email TEXT, is_admin INTEGER NOT NULL,
                officer_department TEXT, PRIMARY KEY(project, uid)
            );
            INSERT OR IGNORE INTO meta VALUES ('sequence', '0');
        """)

    @contextmanager
    def transaction(self):
        with self.lock:
            if self.db.in_transaction:
                yield
                return
            self.db.execute("BEGIN IMMEDIATE")
            try:
                yield
                self.db.commit()
            except BaseException:
                self.db.rollback()
                raise

    def new_id(self):
        with self.lock:
            n = self.db.execute("UPDATE meta SET data = data + 1 WHERE key = 'sequence' RETURNING data").fetchone()[0]
            return f"CR-{datetime.now().year}-{int(n):06d}"

    def remember_user(self, project, user, email):
        with self.lock:
            self.db.execute("""
                INSERT INTO portal_users(project, uid, email, is_admin) VALUES (?, ?, ?, ?)
                ON CONFLICT(project, uid) DO UPDATE SET email=excluded.email, is_admin=excluded.is_admin
            """, (project, user.uid, email, user.role == "admin"))

    def officer_department(self, project, uid):
        with self.lock:
            row = self.db.execute("SELECT officer_department FROM portal_users WHERE project=? AND uid=?",
                                  (project, uid)).fetchone()
            return row[0] if row else None

    def officer_candidates(self, project):
        with self.lock:
            rows = self.db.execute("SELECT uid, email, officer_department FROM portal_users "
                                   "WHERE project=? AND is_admin=0 ORDER BY email, uid", (project,))
            return [{"uid": uid, "email": email, "department": department} for uid, email, department in rows]

    def assign_officer(self, project, uid, department):
        with self.lock:
            return self.db.execute("UPDATE portal_users SET officer_department=? "
                                   "WHERE project=? AND uid=? AND is_admin=0", (department, project, uid)).rowcount == 1

    def add(self, c):
        with self.lock:
            self.db.execute("INSERT INTO complaints VALUES (?, ?)", (c["id"], json.dumps(c)))

    def get(self, cid):
        with self.lock:
            row = self.db.execute("SELECT data FROM complaints WHERE id = ?", (cid,)).fetchone()
            return json.loads(row[0]) if row else None

    def save_submission(self, cid, values, video, prior_update=None):
        with self.transaction():
            if video:
                self.db.execute("INSERT INTO videos VALUES (?, ?)", (video.id, video.data))
            if prior_update:
                current = self.get(cid)
                if current["updated_at"] != prior_update:
                    from .video import ReportChanged
                    raise ReportChanged()
                if video:
                    values = {**values, "videos": {**current.get("videos", {}), video.id: video.reference()}}
                self.update(cid, values)
            else:
                self.add({**values, "videos": {video.id: video.reference()}})

    def video_bytes(self, video_id, size):
        with self.lock:
            return self.db.execute("SELECT data FROM videos WHERE id = ?", (video_id,)).fetchone()[0]

    def update(self, cid, patch):
        with self.lock:
            c = self.get(cid)
            c.update(patch)
            self.db.execute("UPDATE complaints SET data = ? WHERE id = ?", (json.dumps(c), cid))
            return c

    def _rows(self, clause="", params=()):
        with self.lock:
            return [json.loads(r[0]) for r in self.db.execute("SELECT data FROM complaints " + clause, params)]

    def nearby(self, cells, category):
        slots = ",".join("?" for _ in cells)
        return self._rows(f"WHERE data->>'active' = 1 AND data->>'category' = ? AND data->>'$.location.cell' IN ({slots})", (category, *cells))

    def by_user(self, uid):
        return self._rows("WHERE ? IN (SELECT value FROM json_each(data, '$.reporters')) ORDER BY data->>'created_at' DESC", (uid,))

    def queue(self, department, limit=None):
        return self._rows("WHERE data->>'active' = 1 AND (? IS NULL OR data->>'department' = ?) "
                          "ORDER BY data->>'$.priority.score' DESC, data->>'due_at' LIMIT ?", (department, department, -1 if limit is None else limit))

    def active(self):
        return self._rows("WHERE data->>'active' = 1")

    def all(self):
        return self._rows()

    def _meta(self, key, default):
        with self.lock:
            row = self.db.execute("SELECT data FROM meta WHERE key = ?", (key,)).fetchone()
            return json.loads(row[0]) if row else default

    def _save(self, key, value):
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO meta VALUES (?, ?)", (key, json.dumps(value)))

    def clusters(self):
        return self._meta("clusters", [])

    def save_clusters(self, clusters):
        self._save("clusters", clusters)

    def settings(self):
        return self._meta("settings", {})

    def save_settings(self, settings):
        self._save("settings", settings)

    def add_notify(self, cid, email):
        with self.lock:
            self.db.execute("INSERT OR IGNORE INTO subscribers VALUES (?, ?)", (cid, email))

    def notify_emails(self, cid):
        with self.lock:
            return [r[0] for r in self.db.execute("SELECT email FROM subscribers WHERE id = ?", (cid,))]
