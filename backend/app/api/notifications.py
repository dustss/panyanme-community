"""Logged-in user: in-site notifications + channel preferences."""
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import User, UserNotification, UserNotificationPreference
from app.ratelimit import limiter, user_or_ip
from app.schemas.notification import (
    NotificationListResponse,
    NotificationOut,
    NotificationPreferencesOut,
    NotificationPreferencesPatch,
    NotificationReadPatch,
)
from app.services.notification_dispatch import ensure_prefs

router = APIRouter()


@router.get("/me/notifications", response_model=NotificationListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_my_notifications(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    base = (
        select(UserNotification)
        .where(UserNotification.user_id == user.id)
        .order_by(UserNotification.created_at.desc())
    )
    total = db.execute(
        select(func.count())
        .select_from(UserNotification)
        .where(UserNotification.user_id == user.id)
    ).scalar_one()
    unread_count = db.execute(
        select(func.count())
        .select_from(UserNotification)
        .where(
            UserNotification.user_id == user.id,
            UserNotification.read_at.is_(None),
        )
    ).scalar_one()
    rows = (
        db.execute(
            base.offset((page - 1) * page_size).limit(page_size)
        )
        .scalars()
        .all()
    )
    return NotificationListResponse(
        items=[NotificationOut.model_validate(r) for r in rows],
        total=int(total),
        unread_count=int(unread_count),
        page=page,
        page_size=page_size,
    )


@router.patch("/me/notifications/{notification_id}", response_model=NotificationOut)
@limiter.limit(lambda: settings.ratelimit_notification_write, key_func=user_or_ip)
def patch_notification(
    request: Request,
    notification_id: UUID,
    payload: NotificationReadPatch,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.get(UserNotification, notification_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "通知不存在")
    if payload.read:
        row.read_at = datetime.now(timezone.utc)
    else:
        row.read_at = None
    db.commit()
    db.refresh(row)
    return NotificationOut.model_validate(row)


@router.post("/me/notifications/read-all", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_notification_write, key_func=user_or_ip)
def mark_all_notifications_read(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    db.execute(
        update(UserNotification)
        .where(
            UserNotification.user_id == user.id,
            UserNotification.read_at.is_(None),
        )
        .values(read_at=now)
    )
    db.commit()
    return None


@router.get("/me/notification-preferences", response_model=NotificationPreferencesOut)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_notification_preferences(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = db.get(UserNotificationPreference, user.id)
    if row is None:
        return NotificationPreferencesOut(
            allow_gym_admin_promoted=True,
            allow_route_tried=True,
            allow_route_new_beta=True,
            allow_gym_new_route=True,
            allow_site_update=True,
        )
    return NotificationPreferencesOut.model_validate(row)


@router.patch("/me/notification-preferences", response_model=NotificationPreferencesOut)
@limiter.limit(lambda: settings.ratelimit_notification_write, key_func=user_or_ip)
def patch_notification_preferences(
    request: Request,
    payload: NotificationPreferencesPatch,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = payload.model_dump(exclude_unset=True)
    if not data:
        row = db.get(UserNotificationPreference, user.id)
        if row is None:
            return NotificationPreferencesOut(
                allow_gym_admin_promoted=True,
                allow_route_tried=True,
                allow_route_new_beta=True,
                allow_gym_new_route=True,
                allow_site_update=True,
            )
        return NotificationPreferencesOut.model_validate(row)
    pref = ensure_prefs(db, user.id)
    for k, v in data.items():
        setattr(pref, k, v)
    db.commit()
    db.refresh(pref)
    return NotificationPreferencesOut.model_validate(pref)
