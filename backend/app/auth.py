"""Who is calling? Firebase ID tokens in production, simple dev tokens in DEV_MODE.

Roles live in Firebase custom claims: {"role": "citizen" | "staff" | "admin", "department": "..."}.
Dev token format:  dev:<uid>:<role>[:<department>]   e.g.  dev:priya:citizen   dev:khan:staff:Public Works Department (PWD)
"""
import os
import logging
from dataclasses import dataclass

from fastapi import Depends, Header, HTTPException

from .config import LOCAL_AUTH


@dataclass
class Principal:
    uid: str
    role: str = "citizen"
    department: str | None = None
    email: str | None = None
    email_verified: bool = False


def _verify(token: str) -> Principal:
    if LOCAL_AUTH and token.startswith("local."):
        from .local_accounts import accounts
        user = accounts().profile(token)
        return Principal(user["uid"], user["role"], user.get("department"), user.get("email"))
    if LOCAL_AUTH and token.startswith("dev:") and os.getenv("CIVIC_DEMO_PORTAL") != "1":
        parts = token.split(":")
        if len(parts) < 3 or not parts[1]:
            raise HTTPException(401, "bad dev token")
        if parts[1].startswith("account-"):
            raise HTTPException(401, "session required")
        return Principal(parts[1], parts[2], parts[3] if len(parts) > 3 else None, f"{parts[1]}@example.test")
    try:
        from firebase_admin import auth

        d = auth.verify_id_token(token)
    except Exception as e:  # expired, wrong project, malformed
        logging.getLogger(__name__).warning("Firebase token verification failed (%s; cause: %s)",
                                            type(e).__name__, type(e.__cause__).__name__)
        raise HTTPException(401, "invalid token") from e
    return Principal(d["uid"], d.get("role", "citizen"), d.get("department"), d.get("email"), d.get("email_verified") is True)


def token_user(authorization: str = Header(default="")) -> Principal:
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "sign in required")
    return _verify(authorization[7:])


def current_user(user: Principal = Depends(token_user)) -> Principal:
    return user


def staff_user(u: Principal = Depends(current_user)) -> Principal:
    if u.role not in ("staff", "admin"):
        raise HTTPException(403, "staff only")
    if u.role == "staff" and not u.department:
        raise HTTPException(403, "an officer must have an assigned department")
    return u
