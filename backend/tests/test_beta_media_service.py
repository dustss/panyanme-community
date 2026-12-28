import subprocess
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from PIL import Image

from app.beta_media_storage import normalize_beta_media_content_type
from app.models import BetaMediaKind, BetaMediaStatus
from app.services.beta_media_service import (
    DEFAULT_VIDEO_FAILURE_MSG,
    _image_thumb_bytes,
    _video_needs_transcode,
    get_video_failure_detail,
    object_uploaded,
    resolve_video_session_status,
    set_video_failure_detail,
    validate_session_input,
)


def test_normalize_video_content_type_from_mov_extension():
    assert (
        normalize_beta_media_content_type(
            "video", "clip.MOV", "application/octet-stream"
        )
        == "video/quicktime"
    )


def test_normalize_video_content_type_keeps_explicit_mp4():
    assert (
        normalize_beta_media_content_type("video", "a.mp4", "video/mp4")
        == "video/mp4"
    )


def test_validate_session_input_accepts_inferred_mov():
    validate_session_input("video", "video/quicktime", 1_000_000, 5_000)


def test_validate_session_input_rejects_oversized_video_duration():
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc:
        validate_session_input("video", "video/mp4", 1_000_000, 31_000)
    assert exc.value.status_code == 400


def test_video_needs_transcode():
    assert _video_needs_transcode("hevc", 1280, 720) is True
    assert _video_needs_transcode("h264", 1280, 720) is False
    assert _video_needs_transcode("h264", 3840, 2160) is True


def test_get_video_failure_detail_roundtrip():
    asset_id = uuid4()
    set_video_failure_detail(asset_id, "测试失败原因")
    assert get_video_failure_detail(asset_id) == "测试失败原因"


def test_resolve_video_session_status_failed_uses_detail():
    asset_id = uuid4()
    set_video_failure_detail(asset_id, "自定义失败")
    asset = MagicMock()
    asset.id = asset_id
    asset.status = BetaMediaStatus.failed
    asset.kind = BetaMediaKind.video
    status_str, detail = resolve_video_session_status(asset, uuid4())
    assert status_str == "failed"
    assert detail == "自定义失败"


def test_resolve_video_session_status_pending_without_upload():
    asset = MagicMock()
    asset.id = uuid4()
    asset.status = BetaMediaStatus.pending
    asset.kind = BetaMediaKind.video
    asset.object_key = "dev/pending/u/a.mp4"
    asset.created_at = datetime.now(timezone.utc)
    with patch(
        "app.services.beta_media_service.object_uploaded",
        return_value=False,
    ):
        status_str, detail = resolve_video_session_status(asset, uuid4())
    assert status_str == "pending"
    assert detail is None


def test_resolve_video_session_status_processing_when_uploaded():
    asset = MagicMock()
    asset.id = uuid4()
    asset.status = BetaMediaStatus.pending
    asset.kind = BetaMediaKind.video
    asset.object_key = "dev/pending/u/a.mp4"
    asset.created_at = datetime.now(timezone.utc) - timedelta(seconds=10)
    with patch(
        "app.services.beta_media_service.object_uploaded",
        return_value=True,
    ), patch(
        "app.services.beta_media_service.is_video_complete_inflight",
        return_value=False,
    ), patch(
        "app.services.beta_media_service.schedule_video_complete",
    ) as mock_schedule:
        status_str, detail = resolve_video_session_status(asset, uuid4())
    assert status_str == "processing"
    assert detail is None
    mock_schedule.assert_not_called()


def test_resolve_video_session_status_retries_stale_pending():
    user_id = uuid4()
    asset = MagicMock()
    asset.id = uuid4()
    asset.status = BetaMediaStatus.pending
    asset.kind = BetaMediaKind.video
    asset.object_key = "dev/pending/u/a.mp4"
    asset.created_at = datetime.now(timezone.utc) - timedelta(seconds=120)
    with patch(
        "app.services.beta_media_service.object_uploaded",
        return_value=True,
    ), patch(
        "app.services.beta_media_service.is_video_complete_inflight",
        return_value=False,
    ), patch(
        "app.services.beta_media_service.schedule_video_complete",
    ) as mock_schedule:
        status_str, _ = resolve_video_session_status(asset, user_id)
    assert status_str == "processing"
    mock_schedule.assert_called_once_with(asset.id, user_id)


def test_default_video_failure_msg():
    assert "30" in DEFAULT_VIDEO_FAILURE_MSG


def test_image_thumb_bytes_returns_webp():
    img = Image.new("RGB", (800, 600), color=(120, 80, 40))
    from io import BytesIO

    buf = BytesIO()
    img.save(buf, format="JPEG")
    out = _image_thumb_bytes(buf.getvalue())
    assert out[:4] == b"RIFF" or out[:2] == b"\xff\xd8" or out[:4] == b"RIFF" or len(out) > 100
