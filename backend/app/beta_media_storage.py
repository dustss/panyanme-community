"""Beta media object storage: OSS, GCS, or local disk (browser direct PUT or backend proxy)."""
from __future__ import annotations

import json
import os
import tempfile
from dataclasses import dataclass
from datetime import timedelta
from io import BytesIO
from pathlib import Path
from typing import BinaryIO, Optional, Protocol

from app.config import settings


@dataclass(frozen=True)
class ObjectHead:
    content_type: str
    byte_size: int


@dataclass(frozen=True)
class SignedUpload:
    upload_url: str
    upload_headers: dict[str, str]
    expires_in: int


class BetaMediaStorage(Protocol):
    def build_object_key(
        self, *, user_id: str, asset_id: str, kind: str, ext: str, pending: bool
    ) -> str: ...

    def public_url(self, object_key: str) -> str: ...

    def create_signed_upload(
        self, object_key: str, content_type: str, max_bytes: int
    ) -> SignedUpload: ...

    def head_object(self, object_key: str) -> Optional[ObjectHead]: ...

    def download_bytes(self, object_key: str, max_bytes: int) -> bytes: ...

    def download_to_path(self, object_key: str, dest: Path, max_bytes: int) -> None: ...

    def upload_bytes(
        self, object_key: str, data: bytes, content_type: str
    ) -> None: ...

    def delete_object(self, object_key: str) -> None: ...

    def save_stream(
        self,
        object_key: str,
        fileobj: BinaryIO,
        max_bytes: int,
        *,
        content_type: str = "application/octet-stream",
    ) -> int: ...

    @property
    def uses_server_upload_proxy(self) -> bool: ...


def _normalize_prefix(prefix: str) -> str:
    p = (prefix or "dev").strip("/")
    return f"{p}/" if p else ""


_CACHE_CONTROL_IMMUTABLE = "public, max-age=31536000, immutable"


class GcsBetaMediaStorage:
    def __init__(self) -> None:
        from google.cloud import storage
        from google.oauth2 import service_account

        creds_json = (settings.beta_media_gcs_credentials_json or "").strip()
        if creds_json:
            info = json.loads(creds_json)
            credentials = service_account.Credentials.from_service_account_info(info)
            self._client = storage.Client(credentials=credentials, project=info.get("project_id"))
        else:
            self._client = storage.Client()
        bucket_name = settings.beta_media_gcs_bucket.strip()
        if not bucket_name:
            raise RuntimeError("BETA_MEDIA_GCS_BUCKET is required when BETA_MEDIA_STORAGE=gcs")
        self._bucket = self._client.bucket(bucket_name)
        self._prefix = _normalize_prefix(settings.beta_media_gcs_prefix)
        base = (settings.beta_media_public_base or "").rstrip("/")
        if not base:
            base = f"https://storage.googleapis.com/{bucket_name}"
        self._public_base = base

    @property
    def uses_server_upload_proxy(self) -> bool:
        return False

    def build_object_key(
        self, *, user_id: str, asset_id: str, kind: str, ext: str, pending: bool
    ) -> str:
        state = "pending" if pending else "ready"
        safe_ext = ext if ext.startswith(".") else f".{ext}"
        return f"{self._prefix}{state}/{user_id}/{asset_id}{safe_ext}"

    def public_url(self, object_key: str) -> str:
        return f"{self._public_base}/{object_key.lstrip('/')}"

    def create_signed_upload(
        self, object_key: str, content_type: str, max_bytes: int
    ) -> SignedUpload:
        del max_bytes
        blob = self._bucket.blob(object_key)
        ttl = settings.beta_media_signed_url_ttl_sec
        length_range = f"0,{max_bytes}"
        url = blob.generate_signed_url(
            version="v4",
            expiration=timedelta(seconds=ttl),
            method="PUT",
            content_type=content_type,
            headers={"x-goog-content-length-range": length_range},
        )
        return SignedUpload(
            upload_url=url,
            upload_headers={
                "Content-Type": content_type,
                "x-goog-content-length-range": length_range,
            },
            expires_in=ttl,
        )

    def head_object(self, object_key: str) -> Optional[ObjectHead]:
        blob = self._bucket.blob(object_key)
        if not blob.exists():
            return None
        blob.reload()
        return ObjectHead(
            content_type=blob.content_type or "application/octet-stream",
            byte_size=int(blob.size or 0),
        )

    def download_bytes(self, object_key: str, max_bytes: int) -> bytes:
        blob = self._bucket.blob(object_key)
        data = blob.download_as_bytes()
        if len(data) > max_bytes:
            raise ValueError("object too large")
        return data

    def download_to_path(self, object_key: str, dest: Path, max_bytes: int) -> None:
        head = self.head_object(object_key)
        if head is not None and head.byte_size > max_bytes:
            raise ValueError("object too large")
        blob = self._bucket.blob(object_key)
        blob.download_to_filename(str(dest))
        if dest.stat().st_size > max_bytes:
            dest.unlink(missing_ok=True)
            raise ValueError("object too large")

    def upload_bytes(self, object_key: str, data: bytes, content_type: str) -> None:
        blob = self._bucket.blob(object_key)
        blob.upload_from_string(data, content_type=content_type)

    def delete_object(self, object_key: str) -> None:
        blob = self._bucket.blob(object_key)
        if blob.exists():
            blob.delete()

    def save_stream(
        self,
        object_key: str,
        fileobj: BinaryIO,
        max_bytes: int,
        *,
        content_type: str = "application/octet-stream",
    ) -> int:
        blob = self._bucket.blob(object_key)
        total = 0
        try:
            with tempfile.NamedTemporaryFile(delete=True) as tmp:
                path = Path(tmp.name)
                with path.open("wb") as out:
                    while True:
                        chunk = fileobj.read(1024 * 1024)
                        if not chunk:
                            break
                        total += len(chunk)
                        if total > max_bytes:
                            raise ValueError("file too large")
                        out.write(chunk)
                blob.upload_from_filename(
                    str(path),
                    content_type=content_type,
                )
        except Exception:
            if blob.exists():
                blob.delete()
            raise
        return total


class OssBetaMediaStorage:
    """阿里云 OSS；浏览器预签名 PUT 直传，公开读 URL 走 CDN（BETA_MEDIA_PUBLIC_BASE）。"""

    def __init__(self) -> None:
        import oss2

        access_key_id = (settings.beta_media_oss_access_key_id or "").strip()
        access_key_secret = (settings.beta_media_oss_access_key_secret or "").strip()
        if not access_key_id or not access_key_secret:
            raise RuntimeError(
                "BETA_MEDIA_OSS_ACCESS_KEY_ID and BETA_MEDIA_OSS_ACCESS_KEY_SECRET "
                "are required when BETA_MEDIA_STORAGE=oss"
            )
        bucket_name = (settings.beta_media_oss_bucket or "").strip()
        if not bucket_name:
            raise RuntimeError("BETA_MEDIA_OSS_BUCKET is required when BETA_MEDIA_STORAGE=oss")
        endpoint = (settings.beta_media_oss_endpoint or "").strip()
        if not endpoint:
            raise RuntimeError("BETA_MEDIA_OSS_ENDPOINT is required when BETA_MEDIA_STORAGE=oss")
        if not endpoint.startswith("http://") and not endpoint.startswith("https://"):
            endpoint = f"https://{endpoint}"

        auth = oss2.Auth(access_key_id, access_key_secret)
        self._bucket = oss2.Bucket(auth, endpoint, bucket_name, connect_timeout=30)
        prefix = (settings.beta_media_oss_prefix or settings.beta_media_gcs_prefix or "dev").strip()
        self._prefix = _normalize_prefix(prefix)
        base = (settings.beta_media_public_base or "").rstrip("/")
        if not base:
            base = f"https://{bucket_name}.{endpoint.removeprefix('https://').removeprefix('http://')}"
        self._public_base = base

    @property
    def uses_server_upload_proxy(self) -> bool:
        return False

    def build_object_key(
        self, *, user_id: str, asset_id: str, kind: str, ext: str, pending: bool
    ) -> str:
        state = "pending" if pending else "ready"
        safe_ext = ext if ext.startswith(".") else f".{ext}"
        return f"{self._prefix}{state}/{user_id}/{asset_id}{safe_ext}"

    def public_url(self, object_key: str) -> str:
        return f"{self._public_base}/{object_key.lstrip('/')}"

    def create_signed_upload(
        self, object_key: str, content_type: str, max_bytes: int
    ) -> SignedUpload:
        del max_bytes
        ttl = settings.beta_media_signed_url_ttl_sec
        headers = {
            "Content-Type": content_type,
            "Cache-Control": _CACHE_CONTROL_IMMUTABLE,
        }
        url = self._bucket.sign_url(
            "PUT",
            object_key,
            ttl,
            headers=headers,
            slash_safe=True,
        )
        return SignedUpload(
            upload_url=url,
            upload_headers=headers,
            expires_in=ttl,
        )

    def head_object(self, object_key: str) -> Optional[ObjectHead]:
        try:
            meta = self._bucket.head_object(object_key)
        except Exception:
            return None
        return ObjectHead(
            content_type=getattr(meta, "content_type", None) or "application/octet-stream",
            byte_size=int(getattr(meta, "content_length", 0) or 0),
        )

    def download_bytes(self, object_key: str, max_bytes: int) -> bytes:
        result = self._bucket.get_object(object_key)
        data = result.read()
        if len(data) > max_bytes:
            raise ValueError("object too large")
        return data

    def download_to_path(self, object_key: str, dest: Path, max_bytes: int) -> None:
        head = self.head_object(object_key)
        if head is not None and head.byte_size > max_bytes:
            raise ValueError("object too large")
        self._bucket.get_object_to_file(object_key, str(dest))
        if dest.stat().st_size > max_bytes:
            dest.unlink(missing_ok=True)
            raise ValueError("object too large")

    def upload_bytes(self, object_key: str, data: bytes, content_type: str) -> None:
        self._bucket.put_object(
            object_key,
            data,
            headers={
                "Content-Type": content_type,
                "Cache-Control": _CACHE_CONTROL_IMMUTABLE,
            },
        )

    def delete_object(self, object_key: str) -> None:
        self._bucket.delete_object(object_key)

    def save_stream(
        self,
        object_key: str,
        fileobj: BinaryIO,
        max_bytes: int,
        *,
        content_type: str = "application/octet-stream",
    ) -> int:
        total = 0
        chunks: list[bytes] = []
        while True:
            chunk = fileobj.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                raise ValueError("file too large")
            chunks.append(chunk)
        body = b"".join(chunks)
        self._bucket.put_object(
            object_key,
            body,
            headers={
                "Content-Type": content_type,
                "Cache-Control": _CACHE_CONTROL_IMMUTABLE,
            },
        )
        return total


class LocalBetaMediaStorage:
    """Dev fallback: files under STORAGE_LOCAL_ROOT/beta-media/, served via /uploads/beta-media/."""

    def __init__(self) -> None:
        root = Path(settings.storage_local_root).resolve() / "beta-media"
        root.mkdir(parents=True, exist_ok=True)
        self._root = root
        self._prefix = _normalize_prefix(settings.beta_media_gcs_prefix or "local")

    @property
    def uses_server_upload_proxy(self) -> bool:
        return True

    def _path(self, object_key: str) -> Path:
        rel = object_key
        if rel.startswith("/"):
            rel = rel[1:]
        return self._root / rel

    def build_object_key(
        self, *, user_id: str, asset_id: str, kind: str, ext: str, pending: bool
    ) -> str:
        state = "pending" if pending else "ready"
        safe_ext = ext if ext.startswith(".") else f".{ext}"
        return f"{self._prefix}{state}/{user_id}/{asset_id}{safe_ext}"

    def public_url(self, object_key: str) -> str:
        rel = object_key.lstrip("/")
        return f"/uploads/beta-media/{rel}"

    def create_signed_upload(
        self, object_key: str, content_type: str, max_bytes: int
    ) -> SignedUpload:
        del content_type, max_bytes
        asset_id = Path(object_key).stem
        ttl = settings.beta_media_signed_url_ttl_sec
        return SignedUpload(
            upload_url=f"/api/beta-media/sessions/{asset_id}/upload-local",
            upload_headers={},
            expires_in=ttl,
        )

    def head_object(self, object_key: str) -> Optional[ObjectHead]:
        path = self._path(object_key)
        if not path.is_file():
            return None
        import mimetypes

        mime, _ = mimetypes.guess_type(path.name)
        return ObjectHead(
            content_type=mime or "application/octet-stream",
            byte_size=path.stat().st_size,
        )

    def download_bytes(self, object_key: str, max_bytes: int) -> bytes:
        path = self._path(object_key)
        data = path.read_bytes()
        if len(data) > max_bytes:
            raise ValueError("object too large")
        return data

    def download_to_path(self, object_key: str, dest: Path, max_bytes: int) -> None:
        src = self._path(object_key)
        if not src.is_file():
            raise FileNotFoundError(object_key)
        if src.stat().st_size > max_bytes:
            raise ValueError("object too large")
        dest.write_bytes(src.read_bytes())

    def upload_bytes(self, object_key: str, data: bytes, content_type: str) -> None:
        del content_type
        path = self._path(object_key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def save_stream(
        self,
        object_key: str,
        fileobj: BinaryIO,
        max_bytes: int,
        *,
        content_type: str = "application/octet-stream",
    ) -> int:
        del content_type
        path = self._path(object_key)
        path.parent.mkdir(parents=True, exist_ok=True)
        total = 0
        with path.open("wb") as out:
            while True:
                chunk = fileobj.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    path.unlink(missing_ok=True)
                    raise ValueError("file too large")
                out.write(chunk)
        return total

    def delete_object(self, object_key: str) -> None:
        path = self._path(object_key)
        if path.is_file():
            os.remove(path)


_storage: Optional[BetaMediaStorage] = None


def get_beta_media_storage() -> BetaMediaStorage:
    global _storage
    if _storage is not None:
        return _storage
    mode = (settings.beta_media_storage or "local").strip().lower()
    if mode == "gcs":
        _storage = GcsBetaMediaStorage()
    elif mode == "oss":
        _storage = OssBetaMediaStorage()
    else:
        _storage = LocalBetaMediaStorage()
    return _storage


_GENERIC_CONTENT_TYPES = frozenset(
    {"", "application/octet-stream", "binary/octet-stream"}
)


def normalize_beta_media_content_type(
    kind: str, filename: str, content_type: str
) -> str:
    """
    浏览器（尤其 iOS）常对 .mov/.mp4 报空 type 或 application/octet-stream；
    按扩展名补全后再做校验，避免误拒合法视频。
    """
    ct = (content_type or "").strip().lower()
    if ct not in _GENERIC_CONTENT_TYPES:
        return ct
    fn = (filename or "").lower()
    if kind == "video":
        if fn.endswith(".mov"):
            return "video/quicktime"
        if fn.endswith(".mp4") or fn.endswith(".m4v"):
            return "video/mp4"
        if fn.endswith(".webm"):
            return "video/webm"
    elif kind == "image":
        image_by_ext = {
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".webp": "image/webp",
            ".heic": "image/heic",
            ".heif": "image/heif",
        }
        for ext, mime in image_by_ext.items():
            if fn.endswith(ext):
                return mime
    return ct or "application/octet-stream"


def ext_from_filename(filename: str, content_type: str) -> str:
    fn = (filename or "").lower()
    for ext in (".webp", ".jpg", ".jpeg", ".png", ".heic", ".heif", ".mp4", ".mov", ".webm"):
        if fn.endswith(ext):
            return ext if ext.startswith(".") else f".{ext}"
    ct = content_type.lower()
    mapping = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/heic": ".heic",
        "image/heif": ".heif",
        "video/mp4": ".mp4",
        "video/quicktime": ".mov",
        "video/x-m4v": ".m4v",
        "video/webm": ".webm",
    }
    return mapping.get(ct, ".bin")
