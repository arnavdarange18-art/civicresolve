"""Private complaint clips. Only small references are kept on complaint records."""
import io
from dataclasses import dataclass, field
from uuid import uuid4

import av
from fastapi import HTTPException, Request
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

MAX_BYTES = 8 * 1024 * 1024
CHUNK_BYTES = 512 * 1024


class ReportChanged(Exception):
    """Another update reached this complaint before the neighbour's submission."""


@dataclass
class Video:
    data: bytes
    mime: str
    owner: str
    id: str = field(default_factory=lambda: uuid4().hex)

    def reference(self):
        return {"owner": self.owner, "mime": self.mime, "size": len(self.data)}


async def read_upload(request: Request):
    # Bound the entire multipart stream, including requests without Content-Length.
    limit = MAX_BYTES + 400_000
    async def bounded_stream():
        total = 0
        async for chunk in request.stream():
            total += len(chunk)
            if total > limit:
                raise MultiPartException("Video exceeds the 8 MiB limit.")
            yield chunk

    try:
        form = await MultiPartParser(request.headers, bounded_stream(), max_files=1, max_fields=1).parse()
    except MultiPartException as exc:
        raise HTTPException(413 if "8 MiB" in exc.message else 422, exc.message) from exc
    try:
        file, report = form.get("video"), form.get("report")
        if not isinstance(file, UploadFile) or not isinstance(report, str):
            raise HTTPException(422, "Choose a video and include the report details.")
        data = await file.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise HTTPException(413, "Video exceeds the 8 MiB limit.")
        return report, data
    finally:
        await form.close()


def inspect_video(data: bytes, owner: str) -> Video:
    if data[4:8] == b"ftyp":
        fmt, mime = "mov", "video/quicktime" if data[8:12] == b"qt  " else "video/mp4"
    elif data.startswith(bytes.fromhex("1a45dfa3")) and b"webm" in data[:128]:
        fmt, mime = "matroska", "video/webm"
    else:
        raise HTTPException(422, "Choose an MP4, WebM or MOV video.")
    try:
        with av.open(io.BytesIO(data), format=fmt, options={"protocol_whitelist": "pipe"}) as container:
            streams = [s for s in container.streams.video if not (s.disposition & av.stream.Disposition.attached_pic)]
            if not streams or not any(p.size > 0 for p in container.demux(streams[0])):
                raise ValueError("missing video track")
    except (av.FFmpegError, ValueError) as exc:
        raise HTTPException(422, "This file does not contain a readable video track.") from exc
    return Video(data, mime, owner)
