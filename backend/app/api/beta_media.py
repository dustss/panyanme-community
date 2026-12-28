"""Beta media upload sessions (GCS signed URL or local proxy)."""

from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy.orm import Session

from app.beta_media_storage import (
    ext_from_filename,
    get_beta_media_storage,
    normalize_beta_media_content_type,
)
from app.config import settings
from app.deps import get_current_user
from app.models import BetaMediaAsset, BetaMediaKind, BetaMediaStatus, Route, User
from app.ratelimit import limiter, user_or_ip
from app.schemas.beta_media import (
    BetaMediaCompleteOut,
    BetaMediaOut,
    BetaMediaSessionCreate,
    BetaMediaSessionOut,
    BetaMediaSessionStatusOut,
)
from app.db import get_db
from app.services import beta_media_service as svc

router = APIRouter()


def _asset_to_out(asset: BetaMediaAsset) -> BetaMediaOut:
    return BetaMediaOut(
        id=asset.id,
        kind=asset.kind.value if isinstance(asset.kind, BetaMediaKind) else str(asset.kind),  # type: ignore[arg-type]
        public_url=asset.public_url or "",
        thumb_url=asset.thumb_url,
        mime_type=asset.mime_type,
        byte_size=asset.byte_size,
        duration_ms=asset.duration_ms,
        sort_order=asset.sort_order,
    )


@router.post("/sessions", response_model=BetaMediaSessionOut)
@limiter.limit(lambda: settings.ratelimit_beta_media, key_func=user_or_ip)
def create_upload_session(
    request: Request,
    payload: BetaMediaSessionCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    del request
    route = db.get(Route, payload.route_id)
    if route is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")

    mime_type = normalize_beta_media_content_type(
        payload.kind, payload.filename, payload.content_type
    )
    svc.validate_session_input(
        payload.kind,
        mime_type,
        payload.byte_size,
        payload.duration_ms,
    )

    if payload.kind == BetaMediaKind.image.value and payload.sort_order >= settings.beta_media_max_images:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "sort_order out of range")

    storage = get_beta_media_storage()
    ext = ext_from_filename(payload.filename, mime_type)
    asset = BetaMediaAsset(
        user_id=user.id,
        route_id=payload.route_id,
        kind=BetaMediaKind(payload.kind),
        status=BetaMediaStatus.pending,
        object_key="pending",
        mime_type=mime_type,
        sort_order=payload.sort_order,
    )
    db.add(asset)
    db.flush()
    asset.object_key = storage.build_object_key(
        user_id=str(user.id),
        asset_id=str(asset.id),
        kind=payload.kind,
        ext=ext,
        pending=True,
    )
    db.commit()
    db.refresh(asset)

    max_bytes = (
        settings.beta_media_max_image_bytes
        if payload.kind == BetaMediaKind.image.value
        else settings.beta_media_max_video_bytes
    )
    ttl = settings.beta_media_signed_url_ttl_sec
    if storage.uses_server_upload_proxy:
        upload_path = f"/api/beta-media/sessions/{asset.id}/upload-local"
        return BetaMediaSessionOut(
            asset_id=asset.id,
            upload_url=upload_path,
            upload_headers={},
            expires_in=ttl,
            uses_local_upload=True,
            uses_server_upload=True,
        )
    signed = storage.create_signed_upload(asset.object_key, mime_type, max_bytes)
    return BetaMediaSessionOut(
        asset_id=asset.id,
        upload_url=signed.upload_url,
        upload_headers=signed.upload_headers,
        expires_in=signed.expires_in,
        uses_local_upload=False,
        uses_server_upload=False,
    )


@router.post(
    "/sessions/{asset_id}/upload-local",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
)
@limiter.limit(lambda: settings.ratelimit_beta_media, key_func=user_or_ip)
def upload_local_file(
    request: Request,
    asset_id: UUID,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    del request
    storage = get_beta_media_storage()

    asset = db.get(BetaMediaAsset, asset_id)
    if asset is None or asset.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Upload session not found")
    if asset.status != BetaMediaStatus.pending:
        raise HTTPException(status.HTTP_409_CONFLICT, "Upload session is not pending")

    upload_ct = (file.content_type or "").strip().lower()
    if upload_ct and upload_ct not in {"", "application/octet-stream"}:
        kind_str = (
            asset.kind.value
            if isinstance(asset.kind, BetaMediaKind)
            else str(asset.kind)
        )
        normalized = normalize_beta_media_content_type(
            kind_str, file.filename or "", upload_ct
        )
        if normalized not in {"", "application/octet-stream"}:
            asset.mime_type = normalized
            db.flush()

    max_bytes = (
        settings.beta_media_max_image_bytes
        if asset.kind == BetaMediaKind.image
        else settings.beta_media_max_video_bytes
    )
    # 允许对同一 pending 会话重传（上次 complete 失败或网络中断）
    storage.delete_object(asset.object_key)
    try:
        storage.save_stream(
            asset.object_key,
            file.file,
            max_bytes,
            content_type=asset.mime_type,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, str(exc)) from exc
    return None


@router.post("/sessions/{asset_id}/complete", response_model=BetaMediaCompleteOut)
@limiter.limit(lambda: settings.ratelimit_beta_media, key_func=user_or_ip)
def complete_upload_session(
    request: Request,
    asset_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    del request
    asset = db.get(BetaMediaAsset, asset_id)
    if asset is None or asset.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Upload session not found")
    if asset.status == BetaMediaStatus.ready:
        return BetaMediaCompleteOut(status="ready", asset=_asset_to_out(asset))
    if asset.status == BetaMediaStatus.failed:
        detail = svc.get_video_failure_detail(asset.id) or svc.DEFAULT_VIDEO_FAILURE_MSG
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail)
    if asset.status != BetaMediaStatus.pending:
        raise HTTPException(status.HTTP_409_CONFLICT, "Upload session is not pending")

    if asset.kind == BetaMediaKind.video:
        storage = get_beta_media_storage()
        svc.head_uploaded_object(storage, asset.object_key)
        if svc.is_video_complete_inflight(asset.id):
            return BetaMediaCompleteOut(status="processing")
        svc.schedule_video_complete(asset.id, user.id)
        return BetaMediaCompleteOut(status="processing")

    asset = svc.complete_asset(db, asset, user.id)
    return BetaMediaCompleteOut(status="ready", asset=_asset_to_out(asset))


@router.get("/sessions/{asset_id}/status", response_model=BetaMediaSessionStatusOut)
@limiter.limit(lambda: settings.ratelimit_beta_media, key_func=user_or_ip)
def get_upload_session_status(
    request: Request,
    asset_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    del request
    asset = db.get(BetaMediaAsset, asset_id)
    if asset is None or asset.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Upload session not found")
    if asset.status == BetaMediaStatus.ready:
        return BetaMediaSessionStatusOut(status="ready", asset=_asset_to_out(asset))
    if asset.status == BetaMediaStatus.failed:
        return BetaMediaSessionStatusOut(
            status="failed",
            detail=svc.get_video_failure_detail(asset.id)
            or svc.DEFAULT_VIDEO_FAILURE_MSG,
        )
    if asset.kind == BetaMediaKind.video:
        status_str, detail = svc.resolve_video_session_status(asset, user.id)
        return BetaMediaSessionStatusOut(status=status_str, detail=detail)
    return BetaMediaSessionStatusOut(status="pending")


@router.delete("/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_beta_media, key_func=user_or_ip)
def delete_media_asset(
    request: Request,
    asset_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    del request
    asset = db.get(BetaMediaAsset, asset_id)
    if asset is None or asset.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Asset not found")
    svc.delete_asset_storage(asset)
    db.delete(asset)
    db.commit()
    return None
