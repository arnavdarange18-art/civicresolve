"""Local account lifecycle through the same endpoints used by the browser."""
from fastapi.testclient import TestClient

from app import local_accounts
from app.main import app


def test_account_lifecycle(tmp_path, monkeypatch):
    db_path = tmp_path / "users.sqlite3"
    db = local_accounts.Accounts(db_path)
    monkeypatch.setattr(local_accounts, "accounts", lambda: db)
    client = TestClient(app)
    form = {"name": " Mohan ", "email": "Mohan@example.test", "password": "long enough to sign in"}
    assert client.post("/auth/register", json={**form, "password": "short"}).status_code == 422
    response = client.post("/auth/register", json={**form, "role": "admin"})
    assert response.status_code == 201
    data = response.json()
    assert data["user"]["name"] == "Mohan" and data["user"]["role"] == "citizen"
    assert client.post("/auth/register", json={**form, "email": form["email"].lower()}).status_code == 409
    headers = {"Authorization": "Bearer " + data["token"]}
    assert client.get("/me/complaints", headers=headers).status_code == 200
    assert client.get("/staff/queue", headers=headers).status_code == 403
    assert client.post("/auth/login", json={**form, "password": "incorrect"}).status_code == 401
    db.db.close()
    db = local_accounts.Accounts(db_path)
    assert client.get("/auth/session", headers=headers).json()["uid"] == data["user"]["uid"]
    assert client.post("/auth/logout", headers=headers).status_code == 200
    assert client.get("/me/complaints", headers=headers).status_code == 401
    again = client.post("/auth/login", json={**form, "email": form["email"].upper()}).json()
    assert again["user"]["uid"] == data["user"]["uid"] and again["token"] != data["token"]
    with db.db:
        db.db.execute("UPDATE sessions SET expires = 0")
    assert client.get("/auth/session", headers={"Authorization": "Bearer " + again["token"]}).status_code == 401
    demo = client.post("/auth/demo/khan").json()
    assert client.get("/staff/queue", headers={"Authorization": "Bearer " + demo["token"]}).status_code == 200
    db.db.close()
