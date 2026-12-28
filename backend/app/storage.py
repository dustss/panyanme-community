"""Storage abstraction. Local-disk implementation for first cut.

Swap to S3-compatible later by implementing the same interface.
See 需求说明书.md §6.1 (文件与对象存储抽象).
"""
import os
import uuid
from pathlib import Path
from typing import BinaryIO, Protocol


class StorageAdapter(Protocol):
    """Minimal interface required by upload endpoints."""

    def save(self, fileobj: BinaryIO, filename: str, content_type: str) -> str:
        """Persist a file and return a public URL/path the frontend can fetch."""
        ...


class LocalDiskStorage:
    """Writes files into a local directory and serves them via /uploads/* static mount."""

    def __init__(self, root: str, public_prefix: str = "/uploads"):
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.public_prefix = public_prefix.rstrip("/")

    def save(self, fileobj: BinaryIO, filename: str, content_type: str) -> str:
        ext = Path(filename).suffix.lower() or ""
        safe_name = f"{uuid.uuid4().hex}{ext}"
        target = self.root / safe_name
        with target.open("wb") as out:
            while True:
                chunk = fileobj.read(1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)
        return f"{self.public_prefix}/{safe_name}"

    def filesystem_path(self, public_url: str) -> Path:
        rel = public_url.removeprefix(f"{self.public_prefix}/")
        return self.root / rel

    def delete(self, public_url: str) -> None:
        try:
            p = self.filesystem_path(public_url)
            if p.exists() and p.is_file():
                os.remove(p)
        except Exception:
            # best-effort cleanup; missing files are fine
            pass


def make_default_storage() -> LocalDiskStorage:
    from app.config import settings
    return LocalDiskStorage(settings.storage_local_root)
