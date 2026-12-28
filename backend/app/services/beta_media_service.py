"""Beta media business logic: validation, complete, attach, cleanup."""
from __future__ import annotations

import json
import logging
import subprocess
import tempfile
import threading
import time
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Iterable, Literal, Optional, Tuple
from uuid import UUID

from fastapi import HTTPException, status
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from app import image_webp
from app.beta_media_storage import (
    BetaMediaStorage,
    LocalBetaMediaStorage,
    ObjectHead,
    ext_from_filename,
    get_beta_media_storage,
)
from app.config import settings
from app.models import BetaMediaAsset, BetaMediaKind, BetaMediaStatus, Route

log = logging.getLogger("indoorclimbing")
_VIDEO_COMPLETE_INFLIGHT: set[UUID] = set()
_VIDEO_COMPLETE_LOCK = threading.Lock()
_VIDEO_FAILURE_DETAIL: dict[UUID, str] = {}
_VIDEO_FAILURE_DETAIL_LOCK = threading.Lock()
_PENDING_RETRY_AFTER_SEC = 90
DEFAULT_VIDEO_FAILURE_MSG = "视频处理失败，请换一段更短或更常见的格式（MP4/MOV，≤30 秒）"


IMAGE_MIMES = frozenset(
    {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}
)
VIDEO_MIMES = frozenset(
    {"video/mp4", "video/quicktime", "video/x-m4v", "video/webm"}
)
_PLAYBACK_VIDEO_CODECS = frozenset({"h264", "avc1"})
_MAX_VIDEO_LONG_EDGE = 1920
_FFMPEG_TIMEOUT_SEC = 180


def _run_media_subprocess(args: list[str], *, timeout: int = _FFMPEG_TIMEOUT_SEC) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(
            args,
            capture_output=True,
            text=True,
            check=False,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "视频处理超时，请换一段更短或更小的视频（≤30 秒）",
        ) from exc


def _kind_str(kind: BetaMediaKind | str) -> str:
    return kind.value if isinstance(kind, BetaMediaKind) else str(kind)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _format_failure_detail(exc: BaseException) -> str:
    if isinstance(exc, HTTPException):
        detail = exc.detail
        if isinstance(detail, str) and detail.strip():
            return detail.strip()
        if detail is not None:
            return str(detail)
    return "视频处理失败，请稍后重试"


def set_video_failure_detail(asset_id: UUID, detail: str) -> None:
    with _VIDEO_FAILURE_DETAIL_LOCK:
        _VIDEO_FAILURE_DETAIL[asset_id] = detail


def get_video_failure_detail(asset_id: UUID) -> Optional[str]:
    with _VIDEO_FAILURE_DETAIL_LOCK:
        return _VIDEO_FAILURE_DETAIL.get(asset_id)


def clear_video_failure_detail(asset_id: UUID) -> None:
    with _VIDEO_FAILURE_DETAIL_LOCK:
        _VIDEO_FAILURE_DETAIL.pop(asset_id, None)


def object_uploaded(storage: BetaMediaStorage, object_key: str) -> bool:
    return storage.head_object(object_key) is not None


def resolve_video_session_status(
    asset: BetaMediaAsset, user_id: UUID
) -> Tuple[Literal["pending", "processing", "ready", "failed"], Optional[str]]:
    if asset.status == BetaMediaStatus.ready:
        return "ready", None
    if asset.status == BetaMediaStatus.failed:
        return "failed", get_video_failure_detail(asset.id) or DEFAULT_VIDEO_FAILURE_MSG
    if asset.kind != BetaMediaKind.video:
        return "pending", None
    if is_video_complete_inflight(asset.id):
        return "processing", None
    storage = get_beta_media_storage()
    if not object_uploaded(storage, asset.object_key):
        return "pending", None
    created = asset.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    age_sec = (_utcnow() - created).total_seconds()
    if age_sec >= _PENDING_RETRY_AFTER_SEC:
        schedule_video_complete(asset.id, user_id)
    return "processing", None


def head_uploaded_object(storage: BetaMediaStorage, object_key: str) -> ObjectHead:
    """OSS 直传后 HEAD 可能短暂不可见，重试几次。"""
    for attempt in range(6):
        head = storage.head_object(object_key)
        if head is not None:
            return head
        if attempt < 5:
            time.sleep(0.4 * (attempt + 1))
    raise HTTPException(status.HTTP_400_BAD_REQUEST, "Upload not found; PUT file first")


def is_video_complete_inflight(asset_id: UUID) -> bool:
    with _VIDEO_COMPLETE_LOCK:
        return asset_id in _VIDEO_COMPLETE_INFLIGHT


def schedule_video_complete(asset_id: UUID, user_id: UUID) -> None:
    clear_video_failure_detail(asset_id)
    with _VIDEO_COMPLETE_LOCK:
        if asset_id in _VIDEO_COMPLETE_INFLIGHT:
            return
        _VIDEO_COMPLETE_INFLIGHT.add(asset_id)
    thread = threading.Thread(
        target=_run_video_complete_background,
        args=(asset_id, user_id),
        daemon=True,
    )
    thread.start()


def _run_video_complete_background(asset_id: UUID, user_id: UUID) -> None:
    from app.db import SessionLocal

    db = SessionLocal()
    try:
        asset = db.get(BetaMediaAsset, asset_id)
        if asset is None or asset.user_id != user_id:
            return
        if asset.status != BetaMediaStatus.pending:
            return
        log.info("Beta video complete started asset_id=%s", asset_id)
        complete_asset(db, asset, user_id)
        log.info("Beta video complete finished asset_id=%s", asset_id)
        clear_video_failure_detail(asset_id)
    except HTTPException as exc:
        detail_msg = _format_failure_detail(exc)
        log.warning(
            "Beta video complete failed asset_id=%s status=%s detail=%s",
            asset_id,
            exc.status_code,
            detail_msg,
        )
        db.rollback()
        asset = db.get(BetaMediaAsset, asset_id)
        if asset and asset.status == BetaMediaStatus.pending:
            set_video_failure_detail(asset_id, detail_msg)
            asset.status = BetaMediaStatus.failed
            db.commit()
    except Exception as exc:
        log.exception("Beta video complete error asset_id=%s", asset_id)
        db.rollback()
        asset = db.get(BetaMediaAsset, asset_id)
        if asset and asset.status == BetaMediaStatus.pending:
            set_video_failure_detail(asset_id, _format_failure_detail(exc))
            asset.status = BetaMediaStatus.failed
            db.commit()
    finally:
        with _VIDEO_COMPLETE_LOCK:
            _VIDEO_COMPLETE_INFLIGHT.discard(asset_id)
        db.close()


def validate_session_input(
    kind: str, content_type: str, byte_size: int, duration_ms: Optional[int]
) -> None:
    ct = content_type.strip().lower()
    if kind == BetaMediaKind.image.value:
        if ct not in IMAGE_MIMES:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                "不支持的图片格式，请使用 JPEG、PNG、WebP 或 HEIC",
            )
        if byte_size > settings.beta_media_max_image_bytes:
            raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Image too large")
    elif kind == BetaMediaKind.video.value:
        if ct not in VIDEO_MIMES:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                "不支持的视频格式，请使用 MP4 或 MOV（≤30 秒）",
            )
        if byte_size > settings.beta_media_max_video_bytes:
            raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Video too large")
        if duration_ms is not None and duration_ms > settings.beta_media_max_video_seconds * 1000:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f"Video exceeds {settings.beta_media_max_video_seconds}s limit",
            )
    else:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid media kind")


def list_ready_media(
    db: Session, *, user_id: UUID, route_id: UUID
) -> list[BetaMediaAsset]:
    rows = db.execute(
        select(BetaMediaAsset)
        .where(
            BetaMediaAsset.user_id == user_id,
            BetaMediaAsset.route_id == route_id,
            BetaMediaAsset.status == BetaMediaStatus.ready,
        )
        .order_by(BetaMediaAsset.sort_order, BetaMediaAsset.created_at)
    ).scalars()
    return list(rows.all())


def list_ready_media_for_users(
    db: Session, route_id: UUID, user_ids: Iterable[UUID]
) -> dict[UUID, list[BetaMediaAsset]]:
    ids = list(user_ids)
    if not ids:
        return {}
    rows = db.execute(
        select(BetaMediaAsset)
        .where(
            BetaMediaAsset.route_id == route_id,
            BetaMediaAsset.user_id.in_(ids),
            BetaMediaAsset.status == BetaMediaStatus.ready,
        )
        .order_by(BetaMediaAsset.user_id, BetaMediaAsset.sort_order, BetaMediaAsset.created_at)
    ).scalars()
    out: dict[UUID, list[BetaMediaAsset]] = {uid: [] for uid in ids}
    for row in rows.all():
        out.setdefault(row.user_id, []).append(row)
    return out


def _ffprobe_duration_ms(path: Path) -> int:
    proc = _run_media_subprocess(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
    )
    if proc.returncode != 0:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Could not read video duration")
    try:
        seconds = float(proc.stdout.strip())
    except ValueError as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Could not read video duration"
        ) from exc
    return int(seconds * 1000)


def _probe_video_stream(path: Path) -> tuple[str, int, int]:
    proc = _run_media_subprocess(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_name,width,height",
            "-of",
            "json",
            str(path),
        ],
    )
    if proc.returncode != 0:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "无法解析视频流，请使用常见格式的短视频（MP4/MOV 等）",
        )
    try:
        payload = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "无法解析视频流",
        ) from exc
    streams = payload.get("streams") or []
    if not streams:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "视频中未找到画面轨")
    stream = streams[0]
    codec = str(stream.get("codec_name") or "").lower()
    width = int(stream.get("width") or 0)
    height = int(stream.get("height") or 0)
    return codec, width, height


def _video_needs_transcode(codec: str, width: int, height: int) -> bool:
    if codec not in _PLAYBACK_VIDEO_CODECS:
        return True
    if width <= 0 or height <= 0:
        return True
    return max(width, height) > _MAX_VIDEO_LONG_EDGE


def _transcode_video_to_h264_mp4(path: Path, *, max_duration_sec: float) -> bytes:
    """服务端兜底：任意常见容器/编码 → H.264 MP4（1080p、≤5 Mbps）。"""
    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
        out_path = Path(tmp.name)
    try:
        proc = _run_media_subprocess(
            [
                "ffmpeg",
                "-y",
                "-threads",
                "2",
                "-i",
                str(path),
                "-t",
                str(max_duration_sec),
                "-vf",
                "scale=1920:1080:force_original_aspect_ratio=decrease",
                "-c:v",
                "libx264",
                "-profile:v",
                "high",
                "-level",
                "4.1",
                "-b:v",
                "5M",
                "-maxrate",
                "5M",
                "-bufsize",
                "10M",
                "-preset",
                "ultrafast",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "128k",
                "-movflags",
                "+faststart",
                str(out_path),
            ],
        )
        if proc.returncode != 0 or not out_path.is_file():
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "视频无法转码，请换一段更短或更常见的格式（≤30 秒）",
            )
        data = out_path.read_bytes()
        if not data:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "视频转码失败，输出为空",
            )
        return data
    finally:
        out_path.unlink(missing_ok=True)


def _validate_video_for_playback(path: Path) -> None:
    """交付格式须为 H.264 + 长边 ≤1920，便于大陆 Web/微信播放。"""
    codec, width, height = _probe_video_stream(path)
    if codec not in _PLAYBACK_VIDEO_CODECS:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "请上传 H.264 编码的 MP4（MOV/HEVC 请重新压缩后上传）",
        )
    if max(width, height) > _MAX_VIDEO_LONG_EDGE:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "视频分辨率超过 1080p 上限",
        )


def _video_thumb_bytes(video_path: Path) -> bytes:
    with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
        thumb_path = Path(tmp.name)
    try:
        proc = _run_media_subprocess(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(video_path),
                "-ss",
                "00:00:00.500",
                "-vframes",
                "1",
                "-q:v",
                "2",
                str(thumb_path),
            ],
            timeout=60,
        )
        if proc.returncode != 0 or not thumb_path.is_file():
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Could not extract video thumbnail")
        img = Image.open(thumb_path)
        img = ImageOps.exif_transpose(img)
        webp_bytes, _, _ = image_webp.encode_webp(img, 82)
        return webp_bytes
    finally:
        thumb_path.unlink(missing_ok=True)


def _image_thumb_bytes(raw: bytes) -> bytes:
    try:
        img = Image.open(BytesIO(raw))
        img = ImageOps.exif_transpose(img)
        img.thumbnail((720, 720))
        webp_bytes, _, _ = image_webp.encode_webp(img, 82)
        return webp_bytes
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Invalid image") from exc


def complete_asset(db: Session, asset: BetaMediaAsset, user_id: UUID) -> BetaMediaAsset:
    if asset.user_id != user_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your upload session")
    if asset.status != BetaMediaStatus.pending:
        raise HTTPException(status.HTTP_409_CONFLICT, "Upload session is not pending")

    storage = get_beta_media_storage()
    head = head_uploaded_object(storage, asset.object_key)

    max_bytes = (
        settings.beta_media_max_image_bytes
        if asset.kind == BetaMediaKind.image
        else settings.beta_media_max_video_bytes
    )
    if head.byte_size <= 0 or head.byte_size > max_bytes:
        msg = "上传文件体积无效或超过上限"
        set_video_failure_detail(asset.id, msg)
        asset.status = BetaMediaStatus.failed
        db.commit()
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, msg)

    asset.byte_size = head.byte_size
    thumb_key: Optional[str] = None
    final_bytes: Optional[bytes] = None

    if asset.kind == BetaMediaKind.video:
        with tempfile.NamedTemporaryFile(suffix=Path(asset.object_key).suffix) as tmp:
            path = Path(tmp.name)
            storage.download_to_path(asset.object_key, path, max_bytes)
            duration_ms = _ffprobe_duration_ms(path)
            if duration_ms > settings.beta_media_max_video_seconds * 1000:
                msg = f"视频超过 {settings.beta_media_max_video_seconds} 秒上限"
                set_video_failure_detail(asset.id, msg)
                asset.status = BetaMediaStatus.failed
                storage.delete_object(asset.object_key)
                db.commit()
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, msg)
            asset.duration_ms = duration_ms
            codec, width, height = _probe_video_stream(path)
            if _video_needs_transcode(codec, width, height):
                transcoded = _transcode_video_to_h264_mp4(
                    path,
                    max_duration_sec=float(settings.beta_media_max_video_seconds),
                )
                path.write_bytes(transcoded)
                final_bytes = transcoded
                asset.byte_size = len(transcoded)
                asset.mime_type = "video/mp4"
                storage.upload_bytes(asset.object_key, transcoded, "video/mp4")
            else:
                _validate_video_for_playback(path)
            thumb_bytes = _video_thumb_bytes(path)
        thumb_key = storage.build_object_key(
            user_id=str(user_id),
            asset_id=f"{asset.id}-thumb",
            kind="image",
            ext=".webp",
            pending=False,
        )
        storage.upload_bytes(thumb_key, thumb_bytes, "image/webp")
        asset.thumb_url = storage.public_url(thumb_key)
    else:
        raw = storage.download_bytes(asset.object_key, max_bytes)
        thumb_bytes = _image_thumb_bytes(raw)
        thumb_key = storage.build_object_key(
            user_id=str(user_id),
            asset_id=f"{asset.id}-thumb",
            kind="image",
            ext=".webp",
            pending=False,
        )
        storage.upload_bytes(thumb_key, thumb_bytes, "image/webp")
        asset.thumb_url = storage.public_url(thumb_key)

    ready_key = storage.build_object_key(
        user_id=str(user_id),
        asset_id=str(asset.id),
        kind=_kind_str(asset.kind),
        ext=(
            ".mp4"
            if asset.kind == BetaMediaKind.video and asset.mime_type == "video/mp4"
            else Path(asset.object_key).suffix or ".bin"
        ),
        pending=False,
    )
    if ready_key != asset.object_key:
        data = (
            final_bytes
            if final_bytes is not None
            else storage.download_bytes(asset.object_key, max_bytes)
        )
        storage.upload_bytes(ready_key, data, asset.mime_type)
        storage.delete_object(asset.object_key)
        asset.object_key = ready_key

    asset.public_url = storage.public_url(asset.object_key)
    asset.status = BetaMediaStatus.ready
    asset.completed_at = _utcnow()
    try:
        db.commit()
    except StaleDataError as exc:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Upload session was cancelled",
        ) from exc
    db.refresh(asset)
    return asset


def delete_asset_storage(asset: BetaMediaAsset) -> None:
    storage = get_beta_media_storage()
    storage.delete_object(asset.object_key)
    thumb_key = storage.build_object_key(
        user_id=str(asset.user_id),
        asset_id=f"{asset.id}-thumb",
        kind="image",
        ext=".webp",
        pending=False,
    )
    storage.delete_object(thumb_key)


def delete_assets(db: Session, assets: list[BetaMediaAsset], *, commit: bool = True) -> None:
    for asset in assets:
        delete_asset_storage(asset)
        db.delete(asset)
    if commit:
        db.commit()


def delete_all_media_for_interaction(db: Session, user_id: UUID, route_id: UUID) -> None:
    assets = list_ready_media(db, user_id=user_id, route_id=route_id)
    pending = db.execute(
        select(BetaMediaAsset).where(
            BetaMediaAsset.user_id == user_id,
            BetaMediaAsset.route_id == route_id,
            BetaMediaAsset.status == BetaMediaStatus.pending,
        )
    ).scalars().all()
    delete_assets(db, assets + list(pending), commit=True)


def attach_media_assets(
    db: Session,
    *,
    user_id: UUID,
    route_id: UUID,
    media_asset_ids: list[UUID],
) -> None:
    if not media_asset_ids:
        delete_all_media_for_interaction(db, user_id, route_id)
        return

    assets = db.execute(
        select(BetaMediaAsset).where(BetaMediaAsset.id.in_(media_asset_ids))
    ).scalars().all()
    found = {a.id: a for a in assets}
    missing = [mid for mid in media_asset_ids if mid not in found]
    if missing:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown media asset id")

    ordered = [found[mid] for mid in media_asset_ids]
    kinds = {a.kind for a in ordered}
    if len(kinds) != 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot mix images and video")
    kind = kinds.pop()
    storage = get_beta_media_storage()
    for a in ordered:
        if a.user_id != user_id or a.route_id != route_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Media asset scope mismatch")
        if a.status == BetaMediaStatus.ready:
            continue
        if (
            kind == BetaMediaKind.video
            and a.status == BetaMediaStatus.pending
            and object_uploaded(storage, a.object_key)
        ):
            continue
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Media asset is not ready")

    if kind == BetaMediaKind.image:
        if len(ordered) > settings.beta_media_max_images:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                f"At most {settings.beta_media_max_images} images allowed",
            )
    else:
        if len(ordered) != 1:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Exactly one video allowed")

    existing = list_ready_media(db, user_id=user_id, route_id=route_id)
    keep_ids = set(media_asset_ids)
    to_remove = [a for a in existing if a.id not in keep_ids]
    if to_remove:
        delete_assets(db, to_remove, commit=False)


def user_has_beta_content(db: Session, user_id: UUID, route_id: UUID, comment: Optional[str]) -> bool:
    from app.services.beta_stats import is_visible_beta_share

    media = list_ready_media(db, user_id=user_id, route_id=route_id)
    return is_visible_beta_share(comment=comment, has_ready_media=len(media) > 0)
