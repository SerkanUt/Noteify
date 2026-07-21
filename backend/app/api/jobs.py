import uuid
import tempfile
import os

from celery.result import AsyncResult
from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response

from app.core.celery_app import celery_app
from app.services.storage import get_object_bytes, upload_file
from app.workers.transcribe import transcribe_audio, convert_midi
router = APIRouter(prefix="/jobs", tags= ["jobs"])

@router.post("")
async def create_job(file: UploadFile = File(...)):
    job_id = str(uuid.uuid4())
    contents = await file.read()

    tmp_dir = tempfile.gettempdir()
    local_path = os.path.join(tmp_dir, f"{job_id}_{file.filename}")
    with open(local_path, "wb") as f:
        f.write(contents)

    s3_key = f"jobs/{job_id}/input/{file.filename}"
    upload_file(local_path, s3_key)
    os.unlink(local_path)

    if file.filename.lower().endswith(".mid") or file.filename.lower().endswith(".midi"):
        convert_midi.apply_async(
            args=[job_id, s3_key, file.filename],
            task_id=job_id
        )
    else:
        transcribe_audio.apply_async(
            args=[job_id, s3_key, file.filename],
            task_id=job_id
        )
    return {"job_id": job_id, "filename": file.filename}

@router.get("/{job_id}")
async def get_job(job_id: str):
    result = AsyncResult(job_id, app=celery_app)

    if result.state == "PENDING":
        return{"status": "pending"}
    if result.state == "PROGRESS":
        return {"status": "processing", "details": result.info}
    if result.state == "SUCCESS":
        return {"status": "completed", "result": result.result}
    if result.state == "FAILURE":
        return {"status": "failed", "error": str(result.result)}
    
    return {"status": result.state.lower()}

@router.get("/{job_id}/musicxml")
async def get_musicxml(job_id: str):
    key = f"jobs/{job_id}/output/output.xml"
    try:
        data = get_object_bytes(key)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="MusicXML not found")
    return Response(content=data, media_type="application/xml")
