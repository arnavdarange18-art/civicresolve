import pytest

from app.local_store import LocalStore


def test_local_restart_and_rollback(tmp_path):
    path = tmp_path / "local.sqlite3"
    store = LocalStore(path)
    with store.transaction():
        cid = store.new_id()
        store.add({"id": cid, "active": True, "reporters": ["owner"], "created_at": "2026-01-01"})
        store.add_notify(cid, "owner@example.test")
        store.save_settings({"sla": {"Water Supply": 6}})
        store.save_clusters([{"id": "CL-1"}])
    with pytest.raises(ValueError), store.transaction():
        store.update(cid, {"active": False})
        store.new_id()
        raise ValueError("interrupted write")
    store.db.close()
    reopened = LocalStore(path)
    assert reopened.by_user("owner")[0]["active"]
    assert reopened.notify_emails(cid) == ["owner@example.test"]
    assert reopened.settings()["sla"]["Water Supply"] == 6
    assert reopened.clusters() == [{"id": "CL-1"}]
    assert reopened.new_id().endswith("000002")
    reopened.db.close()
