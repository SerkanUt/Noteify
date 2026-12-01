import sys

from celery import Celery

from app.core.config import settings

celery_app = Celery("noteify", broker=settings.redis_url, backend=settings.redis_url)

celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_track_started=True,
    task_default_queue="cpu",
    worker_pool="solo" if sys.platform == "darwin" else "prefork",
    worker_concurrency=1,
    worker_prefetch_multiplier=1,
    result_expires=60 * 60 * 24 * 7,
)

import app.workers.transcribe  # noqa: E402,F401
