import os

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=os.path.join(BACKEND_DIR, ".env"), extra="ignore")

    redis_url: str = "redis://localhost:6379/0"

    storage: str = ""
    local_storage_dir: str = os.path.join(BACKEND_DIR, "storage_data")
    aws_access_key_id: str = ""
    aws_secret_access_key: str = ""
    aws_region: str = "us-east-1"
    s3_bucket: str = ""

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    max_upload_mb: int = 100

    library_dir: str = os.path.join(os.path.dirname(BACKEND_DIR), "frontend", "public", "library")

    @property
    def storage_backend(self) -> str:
        return self.storage or ("s3" if self.s3_bucket else "local")


settings = Settings()
