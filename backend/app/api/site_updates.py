"""Public site update changelog + admin publish."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, require_admin
from app.models import SiteUpdateAnnouncement, User
from app.ratelimit import limiter, user_or_ip
from app.schemas.site_update import (
    SiteUpdateCreate,
    SiteUpdateListResponse,
    SiteUpdateOut,
    SiteUpdatePublishOut,
)
from app.services.site_update_service import publish_site_update

router = APIRouter()


def _to_out(row: SiteUpdateAnnouncement) -> SiteUpdateOut:
    username = row.published_by.username if row.published_by else None
    return SiteUpdateOut(
        id=row.id,
        title=row.title,
        body=row.body,
        version_label=row.version_label,
        published_by_username=username,
        recipient_count=row.recipient_count,
        published_at=row.published_at,
    )


@router.get("/site-updates", response_model=SiteUpdateListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_site_updates(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
):
    del request
    total = db.execute(
        select(func.count()).select_from(SiteUpdateAnnouncement)
    ).scalar_one()
    rows = (
        db.execute(
            select(SiteUpdateAnnouncement)
            .options(joinedload(SiteUpdateAnnouncement.published_by))
            .order_by(SiteUpdateAnnouncement.published_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .unique()
        .all()
    )
    return SiteUpdateListResponse(
        items=[_to_out(r) for r in rows],
        total=int(total),
        page=page,
        page_size=page_size,
    )


@router.get("/site-updates/{announcement_id}", response_model=SiteUpdateOut)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_site_update(
    request: Request,
    announcement_id: UUID,
    db: Session = Depends(get_db),
):
    del request
    row = (
        db.execute(
            select(SiteUpdateAnnouncement)
            .options(joinedload(SiteUpdateAnnouncement.published_by))
            .where(SiteUpdateAnnouncement.id == announcement_id)
        )
        .unique()
        .scalar_one_or_none()
    )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "更新公告不存在")
    return _to_out(row)


admin_router = APIRouter()


@admin_router.post(
    "/site-updates",
    response_model=SiteUpdatePublishOut,
    status_code=status.HTTP_201_CREATED,
)
@limiter.limit(lambda: settings.ratelimit_notification_write, key_func=user_or_ip)
def admin_publish_site_update(
    request: Request,
    payload: SiteUpdateCreate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    del request
    announcement, recipient_count = publish_site_update(
        db,
        title=payload.title,
        body=payload.body,
        version_label=payload.version_label,
        publisher_id=admin.id,
    )
    row = (
        db.execute(
            select(SiteUpdateAnnouncement)
            .options(joinedload(SiteUpdateAnnouncement.published_by))
            .where(SiteUpdateAnnouncement.id == announcement.id)
        )
        .unique()
        .scalar_one()
    )
    return SiteUpdatePublishOut(
        announcement=_to_out(row),
        recipient_count=recipient_count,
    )


@admin_router.get("/site-updates", response_model=SiteUpdateListResponse)
def admin_list_site_updates(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    total = db.execute(
        select(func.count()).select_from(SiteUpdateAnnouncement)
    ).scalar_one()
    rows = (
        db.execute(
            select(SiteUpdateAnnouncement)
            .options(joinedload(SiteUpdateAnnouncement.published_by))
            .order_by(SiteUpdateAnnouncement.published_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .unique()
        .all()
    )
    return SiteUpdateListResponse(
        items=[_to_out(r) for r in rows],
        total=int(total),
        page=page,
        page_size=page_size,
    )
