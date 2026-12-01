import os
import shutil
import tempfile
import uuid

from celery.result import AsyncResult
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from app.core.celery_app import celery_app
from app.core.config import settings
from app.services.storage import storage
from app.workers.transcribe import OUTPUT_FILES, output_key, process_job

router = APIRouter(prefix="/jobs", tags=["jobs"])

AUDIO_EXTS = {".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".aiff", ".aif"}
MIDI_EXTS = {".mid", ".midi"}
AUDIO_TYPES = {
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".flac": "audio/flac", ".m4a": "audio/mp4",
    ".aac": "audio/aac", ".ogg": "audio/ogg", ".aiff": "audio/aiff", ".aif": "audio/aiff",
}

TRANSCRIBERS = {
    "transkun": "Transkun V2 — most accurate piano model, runs on Mac",
    "bytedance": "ByteDance (legacy) — the previous model, for comparison",
    "aria_amt": "aria-amt — robust to phone/noisy recordings, GPU PC only",
}
NOTATIONS = {
    "m2st": "MIDI2ScoreTransformer — learned notation (voices, hands, spelling)",
    "beatgrid": "Beat grid — quantize to detected beats, simple and steady",
    "rubato": "Rubato — end-to-end audio → score (audio only)",
    "musescore": "MuseScore import — baseline (requires MuseScore 4)",
}
GPU_ONLY = {"aria_amt"}


@router.get("/engines")
def engines():
    from app.pipeline.notation import _musescore_exe, m2st_available, rubato_available

    import importlib.util

    available = {"m2st": m2st_available(), "rubato": rubato_available(), "musescore": bool(_musescore_exe())}
    t_available = {"bytedance": importlib.util.find_spec("piano_transcription_inference") is not None}
    return {
        "transcribers": [
            {"id": k, "label": v, "gpu_only": k in GPU_ONLY, "available_here": t_available.get(k, True)}
            for k, v in TRANSCRIBERS.items()
        ],
        "notations": [{"id": k, "label": v, "available_here": available.get(k, True)} for k, v in NOTATIONS.items()],
    }


@router.post("")
async def create_job(
    file: UploadFile = File(...),
    transcriber: str | None = Form(None),
    notation: str | None = Form(None),
    target: str = Form("local"),
):
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in AUDIO_EXTS | MIDI_EXTS:
        raise HTTPException(400, f"Unsupported file type '{ext}'. Upload audio (mp3, wav, …) or MIDI.")
    if transcriber and transcriber not in TRANSCRIBERS:
        raise HTTPException(400, f"Unknown transcriber '{transcriber}'")
    if notation and notation not in NOTATIONS:
        raise HTTPException(400, f"Unknown notation engine '{notation}'")
    if target not in ("local", "gpu"):
        raise HTTPException(400, "target must be 'local' or 'gpu'")

    job_id = str(uuid.uuid4())
    input_key = f"jobs/{job_id}/input/source{ext}"

    with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
        shutil.copyfileobj(file.file, tmp, length=1024 * 1024)
        size = tmp.tell()
    try:
        if size > settings.max_upload_mb * 1024 * 1024:
            raise HTTPException(413, f"File too large (max {settings.max_upload_mb} MB)")
        storage.upload_file(tmp.name, input_key)
    finally:
        os.unlink(tmp.name)

    queue = "gpu" if (target == "gpu" or transcriber in GPU_ONLY) else "cpu"
    process_job.apply_async(
        args=[job_id, input_key, file.filename, transcriber, notation], task_id=job_id, queue=queue
    )
    return {"job_id": job_id, "filename": file.filename, "queue": queue}


@router.get("/{job_id}")
def get_job(job_id: str):
    result = AsyncResult(job_id, app=celery_app)
    if result.state == "PENDING":
        return {"status": "pending"}
    if result.state in ("STARTED", "PROGRESS"):
        return {"status": "processing", "details": result.info if isinstance(result.info, dict) else {}}
    if result.state == "SUCCESS":
        return {"status": "completed", "result": result.result}
    if result.state == "FAILURE":
        return {"status": "failed", "error": str(result.result)}
    return {"status": result.state.lower()}


def _get(key: str, what: str) -> bytes:
    try:
        return storage.get_bytes(key)
    except FileNotFoundError:
        raise HTTPException(404, f"{what} not found")


MEDIA_TYPES = {
    "score.musicxml": "application/vnd.recordare.musicxml+xml",
    "performance.mid": "audio/midi",
    "timing.json": "application/json",
    "meta.json": "application/json",
}
DOWNLOAD_NAMES = {"score.musicxml": "score.musicxml", "performance.mid": "performance.mid"}


@router.get("/{job_id}/files/{name}")
def get_output(job_id: str, name: str, download: bool = False):
    if name not in OUTPUT_FILES:
        raise HTTPException(404, "Unknown file")
    headers = {"Content-Disposition": f'attachment; filename="{name}"'} if download else {}
    return Response(_get(output_key(job_id, name), name), media_type=MEDIA_TYPES[name], headers=headers)


@router.get("/{job_id}/audio")
def get_audio(job_id: str):
    result = AsyncResult(job_id, app=celery_app)
    if result.state != "SUCCESS" or not result.result.get("has_audio"):
        raise HTTPException(404, "No audio for this job")
    key = result.result["input_key"]
    ext = os.path.splitext(key)[1]
    return Response(_get(key, "Audio"), media_type=AUDIO_TYPES.get(ext, "application/octet-stream"))


@router.get("/{job_id}/musicxml")
def get_musicxml(job_id: str):
    return get_output(job_id, "score.musicxml")
