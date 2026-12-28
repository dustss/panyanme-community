"""Validate route image URLs must come from this site's upload storage."""
from __future__ import annotations

from typing import Iterable, Optional
from urllib.parse import urlparse

from fastapi import HTTPException, status

from app.config import settings

_ALLOWED_PREFIXES = ("/uploads/",)


def normalize_site_upload_path(url: str) -> str:
    """Return a canonical `/uploads/...` path or raise 400."""
    raw = (url or "").strip()
    if not raw:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "image URL is required")

    if raw.startswith("//"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "External image URLs are not allowed")

    if raw.startswith("/"):
        path = raw
    elif "://" in raw:
        parsed = urlparse(raw)
        site = urlparse(settings.public_site_url_normalized)
        if parsed.scheme not in ("http", "https"):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "External image URLs are not allowed")
        if parsed.netloc.lower() != site.netloc.lower():
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "External image URLs are not allowed")
        path = parsed.path or ""
    else:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid image URL")

    if not any(path.startswith(prefix) for prefix in _ALLOWED_PREFIXES):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Image must be uploaded via the site upload API (/uploads/...)",
        )
    if ".." in path.split("/"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid image URL path")
    return path


def validate_route_image_urls(
    *,
    image_url: str,
    image_thumb_url: Optional[str] = None,
    source_image_url: Optional[str] = None,
    source_image_thumb_url: Optional[str] = None,
    extra_image_urls: Optional[Iterable[str]] = None,
) -> dict[str, object]:
    """Normalize and validate all route image fields."""
    normalized = {
        "image_url": normalize_site_upload_path(image_url),
        "image_thumb_url": normalize_site_upload_path(image_thumb_url or image_url),
    }
    if source_image_url:
        normalized["source_image_url"] = normalize_site_upload_path(source_image_url)
        normalized["source_image_thumb_url"] = normalize_site_upload_path(
            source_image_thumb_url or source_image_url
        )
    else:
        normalized["source_image_url"] = None
        normalized["source_image_thumb_url"] = None
    normalized["extra_image_urls"] = [
        normalize_site_upload_path(u) for u in (extra_image_urls or [])
    ][:8]
    return normalized
