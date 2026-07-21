import io

import boto3
from botocore.exceptions import ClientError

from app.core.config import settings

s3 = boto3.client(
    "s3",
    aws_access_key_id=settings.aws_access_key_id,
    aws_secret_access_key=settings.aws_secret_access_key,
    region_name=settings.aws_region,
    endpoint_url=f"https://s3.{settings.aws_region}.amazonaws.com",

    
)

def upload_file(local_path: str, s3_key: str):
    s3.upload_file(local_path, settings.s3_bucket, s3_key)

def download_file(s3_key: str, local_path: str):
    s3.download_file(settings.s3_bucket, s3_key, local_path)

def generate_presigned_url(s3_key: str, expiration: int = 3600) -> str:
    return s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": settings.s3_bucket, "Key": s3_key},
        ExpiresIn=expiration
    )

def get_object_bytes(s3_key: str) -> bytes:
    buf = io.BytesIO()
    try:
        s3.download_fileobj(settings.s3_bucket, s3_key, buf)
    except ClientError as e:
        raise FileNotFoundError(s3_key) from e
    return buf.getvalue()
