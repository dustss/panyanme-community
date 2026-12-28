"""用户公开主页统计：社区贡献与完攀活跃度日历。"""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Route, RouteUserInteraction, UserActivityEvent
from app.models.beta_media import BetaMediaAsset, BetaMediaStatus
from app.models.user_activity_event import ActivityKind
from app.schemas.user import UserActivityDayOut, UserCompletionActivityOut

SHANGHAI = ZoneInfo("Asia/Shanghai")
CALENDAR_WEEKS = 24
CALENDAR_DAYS = CALENDAR_WEEKS * 7


def count_routes_uploaded(db: Session, user_id: UUID) -> int:
    return int(
        db.execute(
            select(func.count()).select_from(Route).where(Route.created_by_user_id == user_id)
        ).scalar_one()
        or 0
    )


def count_beta_shares(db: Session, user_id: UUID) -> int:
    """Beta 分享：有文字 Beta 或已就绪 Beta 媒体的线路（去重）。"""
    text_routes = (
        select(RouteUserInteraction.route_id)
        .where(
            RouteUserInteraction.user_id == user_id,
            RouteUserInteraction.comment.isnot(None),
            func.length(func.trim(RouteUserInteraction.comment)) > 0,
        )
        .distinct()
    )
    media_routes = (
        select(BetaMediaAsset.route_id)
        .where(
            BetaMediaAsset.user_id == user_id,
            BetaMediaAsset.status == BetaMediaStatus.ready.value,
        )
        .distinct()
    )
    union_subq = text_routes.union(media_routes).subquery()
    return int(db.execute(select(func.count()).select_from(union_subq)).scalar_one() or 0)


def _aggregate_completion_days(
    occurred_at_list: list[datetime],
    *,
    from_date: date,
    to_date: date,
) -> tuple[list[UserActivityDayOut], int]:
    by_date: dict[date, int] = defaultdict(int)
    for occurred_at in occurred_at_list:
        day = occurred_at.astimezone(SHANGHAI).date()
        if from_date <= day <= to_date:
            by_date[day] += 1

    day_items: list[UserActivityDayOut] = []
    total = 0
    cursor = from_date
    while cursor <= to_date:
        count = by_date.get(cursor, 0)
        total += count
        day_items.append(UserActivityDayOut(date=cursor, count=count))
        cursor += timedelta(days=1)
    return day_items, total


def _calendar_from_date(today: date, *, weeks: int) -> date:
    """周日为一周起点，与前端热力图列对齐。"""
    days_since_sunday = (today.weekday() + 1) % 7
    this_week_sunday = today - timedelta(days=days_since_sunday)
    return this_week_sunday - timedelta(weeks=max(1, weeks) - 1)


def build_completion_activity_calendar(
    db: Session,
    user_id: UUID,
    *,
    weeks: int = CALENDAR_WEEKS,
) -> UserCompletionActivityOut:
    today = datetime.now(SHANGHAI).date()
    span_days = max(1, weeks) * 7
    from_date = _calendar_from_date(today, weeks=weeks)
    grid_end = from_date + timedelta(days=span_days - 1)
    start_utc = datetime.combine(from_date, time.min, tzinfo=SHANGHAI).astimezone(
        timezone.utc
    )

    rows = db.execute(
        select(UserActivityEvent.occurred_at, UserActivityEvent.kind).where(
            UserActivityEvent.user_id == user_id,
            UserActivityEvent.kind.in_(
                (
                    ActivityKind.route_completed.value,
                    ActivityKind.route_tried.value,
                )
            ),
            UserActivityEvent.occurred_at >= start_utc,
        )
    ).all()

    completed_at = [
        row[0] for row in rows if row[1] == ActivityKind.route_completed.value
    ]
    tried_at = [row[0] for row in rows if row[1] == ActivityKind.route_tried.value]
    all_at = [row[0] for row in rows]

    day_items, _ = _aggregate_completion_days(
        all_at,
        from_date=from_date,
        to_date=grid_end,
    )
    _, total_completions = _aggregate_completion_days(
        completed_at,
        from_date=from_date,
        to_date=grid_end,
    )
    _, total_tries = _aggregate_completion_days(
        tried_at,
        from_date=from_date,
        to_date=grid_end,
    )

    return UserCompletionActivityOut(
        from_date=from_date,
        to_date=today,
        days=day_items,
        total_completions=total_completions,
        total_tries=total_tries,
    )
