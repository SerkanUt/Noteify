import os
import shutil

from app.core.config import settings


class LocalStorage:
    def __init__(self, root: str):
        self.root = root

    def _path(self, key: str) -> str:
        path = os.path.abspath(os.path.join(self.root, key))
        if not path.startswith(os.path.abspath(self.root) + os.sep):
            raise ValueError("invalid key")
        return path

    def upload_file(self, local_path: str, key: str) -> None:
        dest = self._path(key)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copyfile(local_path, dest)

    def download_file(self, key: str, local_path: str) -> None:
        try:
            shutil.copyfile(self._path(key), local_path)
        except FileNotFoundError as e:
            raise FileNotFoundError(key) from e

    def get_bytes(self, key: str) -> bytes:
        try:
            with open(self._path(key), "rb") as f:
                return f.read()
        except FileNotFoundError as e:
            raise FileNotFoundError(key) from e


class S3Storage:
    def __init__(self):
        import boto3

        self.bucket = settings.s3_bucket
        self.s3 = boto3.client(
            "s3",
            aws_access_key_id=settings.aws_access_key_id or None,
            aws_secret_access_key=settings.aws_secret_access_key or None,
            region_name=settings.aws_region,
            endpoint_url=f"https://s3.{settings.aws_region}.amazonaws.com",
        )

    def upload_file(self, local_path: str, key: str) -> None:
        self.s3.upload_file(local_path, self.bucket, key)

    def download_file(self, key: str, local_path: str) -> None:
        from botocore.exceptions import ClientError

        try:
            self.s3.download_file(self.bucket, key, local_path)
        except ClientError as e:
            raise FileNotFoundError(key) from e

    def get_bytes(self, key: str) -> bytes:
        import io

        from botocore.exceptions import ClientError

        buf = io.BytesIO()
        try:
            self.s3.download_fileobj(self.bucket, key, buf)
        except ClientError as e:
            raise FileNotFoundError(key) from e
        return buf.getvalue()


storage = S3Storage() if settings.storage_backend == "s3" else LocalStorage(settings.local_storage_dir)
