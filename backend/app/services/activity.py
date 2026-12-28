"""用户活动时间轴写入（幂等）。"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from sqlalchemy import desc, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models import UserActivityEvent
from app.schemas.activity import ActivityEventOut, ActivityListResponse


def record_activity(
    db: Session,
    *,
    user_id: UUID,
    kind: str,
    dedupe_key: str,
    occurred_at: Optional[datetime] = None,
    payload: Optional[dict[str, Any]] = None,
    notify_followers: bool = True,
) -> bool:
    """插入活动事件；若 dedupe_key 已存在则跳过。返回是否新插入。"""
    when = occurred_at or datetime.now(timezone.utc)
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone.utc)
    stmt = (
        pg_insert(UserActivityEvent)
        .values(
            user_id=user_id,
            kind=kind,
            dedupe_key=dedupe_key,
            occurred_at=when,
            payload=payload,
        )
        .on_conflict_do_nothing(constraint="uq_user_activity_events_user_dedupe")
    )
    result = db.execute(stmt)
    inserted = result.rowcount > 0
    if inserted and notify_followers:
        _maybe_notify_followers(db, user_id=user_id, kind=kind, payload=payload)
    return inserted


def _maybe_notify_followers(
    db: Session,
    *,
    user_id: UUID,
    kind: str,
    payload: Optional[dict[str, Any]],
) -> None:
    from app.models import User, UserFollow
    from app.services.notification_dispatch import notify_follow_activity

    actor = db.get(User, user_id)
    if actor is None:
        return
    summaries = {
        "route_completed": "完成了一条线路",
        "route_tried": "尝试了一条线路",
        "route_beta": "发布了 Beta",
        "gym_check_in": "在岩馆打卡",
        "gym_created": "创建了岩馆",
        "route_created": "上传了线路",
        "climbing_plan_created": "发布了攀爬计划",
    }
    summary = summaries.get(kind, "有新的动态")
    follower_ids = db.execute(
        select(UserFollow.follower_id).where(UserFollow.following_id == user_id)
    ).scalars().all()
    for fid in follower_ids:
        notify_follow_activity(
            db,
            recipient_id=fid,
            actor=actor,
            kind=kind,
            summary=summary,
            payload={"activity_kind": kind, **(payload or {})},
        )


def list_activities_for_user(
    db: Session,
    user_id: UUID,
    page: int,
    page_size: int,
) -> ActivityListResponse:
    total = db.execute(
        select(func.count())
        .select_from(UserActivityEvent)
        .where(UserActivityEvent.user_id == user_id)
    ).scalar_one()
    rows = (
        db.execute(
            select(UserActivityEvent)
            .where(UserActivityEvent.user_id == user_id)
            .order_by(desc(UserActivityEvent.occurred_at))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    items = [
        ActivityEventOut(
            id=str(r.id),
            kind=r.kind,
            occurred_at=r.occurred_at,
            payload=r.payload,
        )
        for r in rows
    ]
    return ActivityListResponse(
        items=items,
        total=int(total),
        page=page,
        page_size=page_size,
    )
