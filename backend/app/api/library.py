import json
import os
import re
import shutil
import subprocess
import tempfile
from datetime import date

from celery.result import AsyncResult
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.core.celery_app import celery_app
from app.core.config import settings
from app.services.storage import storage
from app.workers.transcribe import output_key

router = APIRouter(prefix="/library", tags=["library"])

SCORE_FILES = ("score.musicxml", "performance.mid", "timing.json")
KEEP_AUDIO = {".mp3", ".m4a", ".ogg", ".aac"}
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


class PublishRequest(BaseModel):
    job_id: str
    title: str


class RenameRequest(BaseModel):
    title: str


def _root() -> str:
    os.makedirs(settings.library_dir, exist_ok=True)
    return os.path.abspath(settings.library_dir)


def _index_path() -> str:
    return os.path.join(_root(), "index.json")


def _read_index() -> list[dict]:
    try:
        with open(_index_path(), encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return []


def _write_atomic(path: str, data: bytes) -> None:
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-")
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def _write_index(entries: list[dict]) -> None:
    _write_atomic(_index_path(), (json.dumps(entries, indent=2, ensure_ascii=False) + "\n").encode("utf-8"))


def _song_dir(slug: str) -> str:
    if not SLUG_RE.match(slug):
        raise HTTPException(400, "Invalid song id")
    path = os.path.abspath(os.path.join(_root(), slug))
    if os.path.dirname(path) != _root():
        raise HTTPException(400, "Invalid song id")
    return path


def _clean_title(title: str) -> str:
    title = " ".join(title.split())
    if not title:
        raise HTTPException(400, "Title can't be empty")
    return title[:120]


def _unique_slug(title: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60].strip("-") or "song"
    slug, n = base, 2
    while slug in taken or os.path.exists(os.path.join(_root(), slug)):
        slug, n = f"{base}-{n}", n + 1
    return slug


def _get(key: str) -> bytes:
    try:
        return storage.get_bytes(key)
    except FileNotFoundError:
        raise HTTPException(404, f"Missing file for this job: {os.path.basename(key)}")


def _audio_bytes(input_key: str) -> tuple[bytes, str]:
    ext = os.path.splitext(input_key)[1].lower()
    data = _get(input_key)
    if ext in KEEP_AUDIO:
        return data, ext
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = os.path.join(tmp, "in" + ext), os.path.join(tmp, "out.mp3")
        with open(src, "wb") as f:
            f.write(data)
        proc = subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", src, "-codec:a", "libmp3lame", "-b:a", "192k", dst],
            capture_output=True,
            text=True,
        )
        if proc.returncode != 0:
            raise HTTPException(500, f"Couldn't convert the recording to mp3: {proc.stderr[-300:]}")
        with open(dst, "rb") as f:
            return f.read(), ".mp3"


@router.get("")
def list_songs():
    return _read_index()


@router.post("")
def publish(req: PublishRequest):
    title = _clean_title(req.title)
    result = AsyncResult(req.job_id, app=celery_app)
    if result.state != "SUCCESS" or not isinstance(result.result, dict):
        raise HTTPException(404, "That job isn't finished or no longer exists")
    job = result.result

    files = {name: _get(output_key(req.job_id, name)) for name in SCORE_FILES}
    audio = _audio_bytes(job["input_key"]) if job.get("has_audio") else None
    meta = job.get("meta") or {}
    timing = json.loads(files["timing.json"])

    entries = _read_index()
    slug = _unique_slug(title, {e["slug"] for e in entries})
    folder = _song_dir(slug)
    os.makedirs(folder)
    try:
        for name, data in files.items():
            _write_atomic(os.path.join(folder, name), data)
        audio_name = None
        if audio:
            audio_name = "audio" + audio[1]
            _write_atomic(os.path.join(folder, audio_name), audio[0])
    except Exception:
        shutil.rmtree(folder, ignore_errors=True)
        raise

    entry = {
        "slug": slug,
        "title": title,
        "published": date.today().isoformat(),
        "duration": round(float(timing.get("duration") or 0), 2),
        "bpm": round(meta["bpm"]) if meta.get("bpm") else None,
        "transcriber": meta.get("transcriber"),
        "notation": meta.get("notation"),
        "audio": audio_name,
    }
    _write_index([entry, *entries])
    return entry


@router.patch("/{slug}")
def rename(slug: str, req: RenameRequest):
    _song_dir(slug)
    entries = _read_index()
    for e in entries:
        if e["slug"] == slug:
            e["title"] = _clean_title(req.title)
            _write_index(entries)
            return e
    raise HTTPException(404, "Song not found")


@router.delete("/{slug}")
def unpublish(slug: str):
    folder = _song_dir(slug)
    entries = _read_index()
    remaining = [e for e in entries if e["slug"] != slug]
    if len(remaining) == len(entries) and not os.path.isdir(folder):
        raise HTTPException(404, "Song not found")
    _write_index(remaining)
    shutil.rmtree(folder, ignore_errors=True)
    return {"ok": True}
