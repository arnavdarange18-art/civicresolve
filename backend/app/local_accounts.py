"""Email/password accounts and opaque sessions for the loopback demo server."""
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
from functools import lru_cache
from pathlib import Path
from threading import RLock

from fastapi import APIRouter, Header, HTTPException, Response
from pydantic import BaseModel, Field, SecretStr

router = APIRouter(prefix="/auth")
DEMO_USERS = {
    "priya": {"uid": "priya", "name": "Priya", "role": "citizen"},
    "khan": {"uid": "khan", "name": "A. Khan", "role": "staff", "department": "Public Works Department (PWD)"},
    "admin": {"uid": "admin", "name": "Control room", "role": "admin"},
}
DURATION = 7 * 24 * 3600


def password_digest(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)


def token_digest(token):
    return hashlib.sha256(token.encode()).digest()


class Accounts:
    def __init__(self, path):
        if path != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.lock = RLock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS accounts (
                uid TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
                salt BLOB NOT NULL, password_hash BLOB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                digest BLOB PRIMARY KEY, uid TEXT NOT NULL, expires INTEGER NOT NULL
            );
        """)

    def session(self, user):
        token = "local." + secrets.token_urlsafe(32)
        now = int(time.time())
        self.db.execute("DELETE FROM sessions WHERE expires <= ?", (now,))
        self.db.execute("INSERT INTO sessions VALUES (?, ?, ?)", (token_digest(token), user["uid"], now + DURATION))
        return {"user": user, "token": token}

    def profile(self, token):
        with self.lock:
            row = self.db.execute(
                "SELECT s.uid, a.name, a.email FROM sessions s LEFT JOIN accounts a ON a.uid = s.uid "
                "WHERE s.digest = ? AND s.expires > ?", (token_digest(token), int(time.time()))
            ).fetchone()
        if not row:
            raise HTTPException(401, "invalid_session")
        uid, name, email = row
        if uid in DEMO_USERS:
            return {**DEMO_USERS[uid], "email": f"{uid}@example.test"}
        return {"uid": uid, "name": name, "email": email, "role": "citizen"}


@lru_cache
def accounts():
    return Accounts(os.getenv("CIVIC_LOCAL_DB") or ":memory:")


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: SecretStr = Field(min_length=1, max_length=128)


class Registration(Credentials):
    name: str = Field(min_length=1, max_length=100)


def bearer(authorization):
    if not authorization.startswith("Bearer local."):
        raise HTTPException(401, "invalid_session")
    return authorization[7:]


@router.post("/register", status_code=201)
def register(body: Registration, response: Response):
    email, name = body.email.strip().casefold(), body.name.strip()
    password = body.password.get_secret_value()
    if not name or len(password) < 8 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(422, "invalid_registration")
    uid = "account-" + secrets.token_hex(16)
    salt = secrets.token_bytes(16)
    digest = password_digest(password, salt)
    store = accounts()
    with store.lock, store.db:
        try:
            store.db.execute("INSERT INTO accounts VALUES (?, ?, ?, ?, ?)", (uid, email, name, salt, digest))
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, "email_in_use") from exc
        response.headers["Cache-Control"] = "no-store"
        return store.session({"uid": uid, "name": name, "email": email, "role": "citizen"})


@router.post("/login")
def login(body: Credentials, response: Response):
    store = accounts()
    email = body.email.strip().casefold()
    with store.lock:
        row = store.db.execute("SELECT uid, name, salt, password_hash FROM accounts WHERE email = ?", (email,)).fetchone()
    digest = password_digest(body.password.get_secret_value(), row[2] if row else bytes(16))
    if not row or not hmac.compare_digest(digest, row[3]):
        raise HTTPException(401, "invalid_credentials")
    with store.lock, store.db:
        response.headers["Cache-Control"] = "no-store"
        return store.session({"uid": row[0], "name": row[1], "email": email, "role": "citizen"})


@router.post("/demo/{persona}")
def demo(persona: str, response: Response):
    if persona not in DEMO_USERS:
        raise HTTPException(404, "unknown_persona")
    store = accounts()
    with store.lock, store.db:
        response.headers["Cache-Control"] = "no-store"
        return store.session(DEMO_USERS[persona])


@router.get("/session")
def session_profile(response: Response, authorization: str = Header(default="")):
    response.headers["Cache-Control"] = "no-store"
    return accounts().profile(bearer(authorization))


@router.post("/logout")
def logout(authorization: str = Header(default="")):
    store = accounts()
    with store.lock, store.db:
        store.db.execute("DELETE FROM sessions WHERE digest = ?", (token_digest(bearer(authorization)),))
    return {"ok": True}
