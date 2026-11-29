from fastapi.testclient import TestClient

import app.main as main
from app.auth import Principal, token_user
from app.local_store import LocalStore
from types import SimpleNamespace
from contextlib import nullcontext


def test_officer_assignment_and_reassignment(tmp_path, monkeypatch):
    path = tmp_path / "portal.sqlite3"
    store = LocalStore(path)
    monkeypatch.setattr(main, "store", store)
    monkeypatch.setattr(main, "LOCAL_AUTH", True)
    client = TestClient(main.app)
    user = Principal("citizen-id", email="resident@example.com", email_verified=True)
    admin = Principal("admin-id", role="admin")
    identity = user
    monkeypatch.setitem(main.app.dependency_overrides, token_user, lambda: identity)
    assert client.get("/me/access").json()["role"] == "citizen"
    assert client.get("/admin/officers/candidates").status_code == 403
    assert client.get("/staff/queue").status_code == 403
    identity = admin
    client.get("/me/access")
    candidates = client.get("/admin/officers/candidates").json()
    assert candidates == [{"uid": user.uid, "email": user.email, "department": None}]
    a, b = client.get("/departments").json()[:2]
    def assign(uid, dept):
        return client.put("/admin/officers", json={"uid": uid, "department": dept})
    assert assign(admin.uid, a).status_code == 409
    assert assign("missing", a).status_code == 409
    assert assign(user.uid, "unknown").status_code == 422
    assert assign(user.uid, a).status_code == 200
    store.db.close()
    store = LocalStore(path)
    monkeypatch.setattr(main, "store", store)
    identity = user
    assert client.get("/me/access").json() == {"role": "staff", "department": a}
    assert assign(user.uid, b).status_code == 403
    assert client.get("/staff/queue").status_code == 200
    store.add({"id": "case-b", "department": b, "active": True, "reporters": []})
    assert client.get("/complaints/case-b").status_code == 403
    identity = admin
    assert assign(user.uid, b).status_code == 200
    identity = user
    assert client.get("/me/access").json()["department"] == b
    assert store.officer_department("another-project", user.uid) is None
    store.db.close()


def test_firebase_assignment_uses_auth_even_with_local_complaints(tmp_path, monkeypatch):
    from app import firebase_officers

    local = LocalStore(tmp_path / "cases.sqlite3")
    monkeypatch.setattr(main, "store", local)
    monkeypatch.setattr(main, "LOCAL_AUTH", False)
    admin = Principal("admin", role="admin")
    monkeypatch.setitem(main.app.dependency_overrides, token_user, lambda: admin)
    target = SimpleNamespace(uid="officer", disabled=False, custom_claims={"team": "city"})
    monkeypatch.setattr(firebase_officers, "directory", lambda token: nullcontext(None))
    monkeypatch.setattr(firebase_officers.auth, "get_user", lambda uid, app: target)
    writes = []
    monkeypatch.setattr(firebase_officers.auth, "set_custom_user_claims", lambda uid, claims, app: writes.append((uid, claims)))
    client = TestClient(main.app)
    dept = client.get("/departments").json()[0]
    body = {"uid": "officer", "department": dept}
    assert client.put("/admin/officers", json=body).status_code == 200
    assert writes == [("officer", {"team": "city", "role": "staff", "department": dept})]
    assert local.officer_department(main.identity_namespace, "officer") is None
    target.custom_claims = {"role": "admin"}
    assert client.put("/admin/officers", json=body).status_code == 409
    assert len(writes) == 1
    local.db.close()
def test_stale_firebase_privileges_cannot_access_staff(monkeypatch):
    from types import SimpleNamespace
    from app.auth import Principal
    store = SimpleNamespace(expected_privileges=lambda uid: ("citizen", None))
    monkeypatch.setattr(main, "postgres_url", "configured")
    monkeypatch.setattr(main, "store", store)
    from fastapi import HTTPException
    import pytest
    with pytest.raises(HTTPException) as err:
        main.portal_user(Principal("former-officer", role="staff", department="Water"))
    assert err.value.status_code == 401
    store.expected_privileges = lambda uid: ("staff", "Water")
    assert main.portal_user(Principal("officer", role="staff", department="Water")).role == "staff"
