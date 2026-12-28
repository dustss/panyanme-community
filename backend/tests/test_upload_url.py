"""Tests for site upload URL validation."""
import pytest
from fastapi import HTTPException

from app.upload_url import normalize_site_upload_path, validate_route_image_urls


def test_accepts_uploads_path():
    assert normalize_site_upload_path("/uploads/abc.webp") == "/uploads/abc.webp"


def test_accepts_same_site_absolute_url(monkeypatch):
    monkeypatch.setattr(
        "app.upload_url.settings.public_site_url",
        "https://climbing.example.org",
    )
    assert (
        normalize_site_upload_path("https://climbing.example.org/uploads/x.webp")
        == "/uploads/x.webp"
    )


def test_rejects_external_url():
    with pytest.raises(HTTPException) as exc:
        normalize_site_upload_path("https://evil.example/x.gif")
    assert exc.value.status_code == 400


def test_rejects_protocol_relative():
    with pytest.raises(HTTPException) as exc:
        normalize_site_upload_path("//evil.example/uploads/x.webp")
    assert exc.value.status_code == 400


def test_validate_route_image_urls_normalizes_thumb():
    out = validate_route_image_urls(image_url="/uploads/main.webp")
    assert out["image_url"] == "/uploads/main.webp"
    assert out["image_thumb_url"] == "/uploads/main.webp"
    assert out["extra_image_urls"] == []
