"""Video submissions must survive restart and keep each reporter's evidence private."""
import io
import json

import av
import numpy as np
import pytest
from fastapi.testclient import TestClient

import app.main as main
from app.local_store import LocalStore
from app.video import CHUNK_BYTES, MAX_BYTES
from tests.fake_firestore import fake_store


@pytest.fixture(scope="module")
def mp4():
    output = io.BytesIO()
    with av.open(output, "w", format="mp4") as container:
        stream = container.add_stream("mpeg4", rate=5)
        stream.width = stream.height = 32
        frame = av.VideoFrame.from_ndarray(np.zeros((32, 32, 3), dtype=np.uint8), format="rgb24")
        for packet in [*stream.encode(frame), *stream.encode()]:
            container.mux(packet)
    return output.getvalue() + (CHUNK_BYTES + 8).to_bytes(4, "big") + b"free" + bytes(CHUNK_BYTES)


def token(name):
    return {"Authorization": "Bearer dev:" + name}


@pytest.mark.parametrize("storage", ["sqlite", "firestore", "memory"])
def test_submit_join_and_read_video(storage, tmp_path, monkeypatch, mp4):
    dbfile = tmp_path / "reports.sqlite3"
    store = {"sqlite": lambda: LocalStore(dbfile), "firestore": fake_store, "memory": main.MemoryStore}[storage]()
    monkeypatch.setattr(main, "store", store)
    client = TestClient(main.app)
    report = {"text": "Large pothole on the road outside school", "lat": 28.62, "lng": 77.2}
    owner = token("owner:citizen")
    neighbour = token("neighbour:citizen")
    files = {"video": ("issue.mp4", mp4, "video/mp4")}
    def submit(headers, metadata):
        return client.post("/complaints/with-video", headers=headers, files=files, data={"report": json.dumps(metadata)})
    assert submit({}, report).status_code == 401
    created = submit(owner, report)
    assert created.status_code == 201, created.text
    cid = created.json()["id"]
    joined = submit(neighbour, {**report, "join_id": cid})
    assert joined.status_code == 201, joined.text
    assert submit(neighbour, {**report, "join_id": cid}).status_code == 409
    if storage == "sqlite":
        store.db.close()
        store = LocalStore(dbfile)
        monkeypatch.setattr(main, "store", store)
    route = f"/complaints/{cid}"
    detail = client.get(route, headers=owner).json()
    first, = detail["videos"]
    second, = client.get(route, headers=neighbour).json()["videos"]
    assert first != second
    officer = token("officer:staff:" + detail["department"])
    assert set(client.get(route, headers=officer).json()["videos"]) == {first, second}
    url = f"{route}/videos/{first}"
    for headers in [owner, officer, token("admin:admin")]:
        result = client.get(url, headers=headers)
        assert result.content == mp4 and result.headers["content-type"] == "video/mp4"
        assert "no-store" in result.headers["cache-control"]
    assert client.get(url, headers=neighbour).status_code == 404
    assert client.get(url, headers=token("third:citizen")).status_code == 403
    assert client.get(url, headers=token("other:staff:Other department")).status_code == 403
    assert client.get(url).status_code == 401
    assert "videos" not in client.get("/track/" + cid).json()
    if storage == "sqlite":
        store.db.close()


@pytest.mark.parametrize(("file", "status"), [(b"", 422), (b"not a movie", 422),
                          (b"\x00\x00\x00\x14ftypisom" + bytes(64), 422), (bytes(MAX_BYTES + 1), 413)],
                         ids=["empty", "wrong-format", "broken-container", "oversize"])
def test_bad_clip_leaves_no_complaint(file, status, monkeypatch):
    store = main.MemoryStore()
    monkeypatch.setattr(main, "store", store)
    response = TestClient(main.app).post("/complaints/with-video", headers=token("owner:citizen"),
        files={"video": ("issue.mp4", file, "video/mp4")},
        data={"report": json.dumps({"text": "Broken road", "lat": 28.6, "lng": 77.1})})
    assert response.status_code == status
    assert store.all() == []
