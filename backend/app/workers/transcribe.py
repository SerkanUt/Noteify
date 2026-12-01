import os
import socket
import tempfile

from app.core.celery_app import celery_app
from app.services.storage import storage

OUTPUT_FILES = ("performance.mid", "score.musicxml", "timing.json", "meta.json")


def output_key(job_id: str, name: str) -> str:
    return f"jobs/{job_id}/output/{name}"


@celery_app.task(bind=True, name="process_job")
def process_job(self, job_id: str, input_key: str, filename: str, transcriber: str | None, notation: str | None):
    from app.pipeline.run import run_pipeline

    def progress(step: str, pct: int):
        self.update_state(state="PROGRESS", meta={"step": step, "pct": pct})

    with tempfile.TemporaryDirectory() as tmp:
        progress("Downloading…", 5)
        local_input = os.path.join(tmp, "input" + os.path.splitext(input_key)[1])
        storage.download_file(input_key, local_input)

        out_dir = os.path.join(tmp, "out")
        meta = run_pipeline(local_input, out_dir, transcriber=transcriber, notation=notation, progress=progress)

        progress("Uploading results…", 95)
        for name in OUTPUT_FILES:
            storage.upload_file(os.path.join(out_dir, name), output_key(job_id, name))

    return {
        "filename": filename,
        "input_key": input_key,
        "has_audio": "transcriber" in meta,
        "worker": socket.gethostname(),
        "meta": meta,
    }
