"""Officer assignments live in Firebase Auth custom claims, keyed by UID."""
import os
from contextlib import contextmanager
from uuid import uuid4

import firebase_admin
from fastapi import HTTPException
from firebase_admin import auth, exceptions
from google.auth.credentials import AnonymousCredentials
from google.auth.exceptions import RefreshError
from google.oauth2.credentials import Credentials


@contextmanager
def directory(access_token=None):
    default = firebase_admin.get_app()
    temporary = None
    try:
        if isinstance(default.credential.get_credential(), AnonymousCredentials) and not os.getenv("FIREBASE_AUTH_EMULATOR_HOST"):
            if not access_token:
                raise HTTPException(428, "Connect your project-owner Google account to manage officers in this session.")
            temporary = firebase_admin.initialize_app(Credentials(access_token), {"projectId": default.project_id}, name=uuid4().hex)
        yield temporary or default
    except auth.UserNotFoundError as exc:
        raise HTTPException(404, "This Firebase account no longer exists.") from exc
    except (exceptions.UnauthenticatedError, RefreshError) as exc:
        raise HTTPException(428 if temporary else 503, "Firebase authorization expired. Reconnect the directory.") from exc
    except exceptions.PermissionDeniedError as exc:
        raise HTTPException(403, "This Google identity needs Firebase Authentication user-management permission in this project.") from exc
    except exceptions.FirebaseError as exc:
        raise HTTPException(503, "Firebase Authentication is unavailable. Try again.") from exc
    finally:
        if temporary:
            firebase_admin.delete_app(temporary)


def candidates(app):
    people = []
    for user in auth.list_users(app=app).iterate_all():
        claims = user.custom_claims or {}
        if not user.disabled and claims.get("role") != "admin":
            people.append({"uid": user.uid, "email": user.email if user.email_verified else None,
                           "department": claims.get("department") if claims.get("role") == "staff" else None})
    return sorted(people, key=lambda p: (p["email"] or p["uid"]).casefold())


def assign(app, uid, department, record_privileges=None):
    target = auth.get_user(uid, app=app)
    claims = target.custom_claims or {}
    if target.disabled or claims.get("role") == "admin":
        raise HTTPException(409, "Choose an active Firebase user who is not an admin.")
    if record_privileges:
        record_privileges(uid, "staff", department)
    if claims.get("role") == "staff" and claims.get("department") == department:
        return
    auth.set_custom_user_claims(uid, {**claims, "role": "staff", "department": department}, app=app)
    if claims.get("role") == "staff":
        auth.revoke_refresh_tokens(uid, app=app)
