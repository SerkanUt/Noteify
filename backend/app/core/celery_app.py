import sys

from celery import Celery
from app.core.config import settings

celery_app = Celery(
    "sheet_music",
    broker=settings.redis_url,
    backend=settings.redis_url,
)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_track_started=True,
    worker_pool="solo" if sys.platform == "darwin" else "prefork",
)

import app.workers.transcribe 