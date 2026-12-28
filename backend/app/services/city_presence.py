"""同城出现：登录用户上报当前城市，一周内可被同城用户看见。"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import exists, func, or_, select, update
from sqlalchemy.orm import Session

from app.models import Gym, User
from app.schemas.common import UserBrief

CITY_PRESENCE_DAYS = 7
CITY_PRESENCE_LIST_LIMIT = 48
_TOUCH_THROTTLE = timedelta(minutes=30)


def city_exists(db: Session, city: str) -> bool:
    normalized = city.strip()
    if not normalized:
        return False
    return bool(
        db.scalar(select(exists().where(Gym.city == normalized)))
    )


def touch_last_city(
    db: Session,
    user_id: UUID,
    city: str,
    *,
    force: bool = False,
) -> str | None:
    """写入用户最后出现城市；同城 30 分钟内节流，换城立即更新。"""
    normalized = city.strip()
    if not normalized or not city_exists(db, normalized):
        return None

    now = datetime.now(timezone.utc)
    stmt = update(User).where(User.id == user_id)
    if not force:
        cutoff = now - _TOUCH_THROTTLE
        stmt = stmt.where(
            or_(
                User.last_city.is_(None),
                User.last_city != normalized,
                User.last_city_at.is_(None),
                User.last_city_at < cutoff,
            )
        )
    result = db.execute(
        stmt.values(last_city=normalized, last_city_at=now)
    )
    if result.rowcount:
        db.commit()
    return normalized


def list_city_active_users(
    db: Session,
    *,
    city: str,
    exclude_user_id: UUID | None = None,
    within_days: int = CITY_PRESENCE_DAYS,
    limit: int = CITY_PRESENCE_LIST_LIMIT,
) -> tuple[list[User], int]:
    """同城近 N 天出现过的用户（按最近出现时间倒序）。"""
    normalized = city.strip()
    if not normalized:
        return [], 0

    cutoff = datetime.now(timezone.utc) - timedelta(days=max(1, within_days))
    filters = [
        User.last_city == normalized,
        User.last_city_at.is_not(None),
        User.last_city_at >= cutoff,
    ]
    if exclude_user_id is not None:
        filters.append(User.id != exclude_user_id)

    total = int(
        db.scalar(select(func.count()).select_from(User).where(*filters)) or 0
    )
    rows = list(
        db.scalars(
            select(User)
            .where(*filters)
            .order_by(User.last_city_at.desc(), User.id.asc())
            .limit(max(1, min(limit, CITY_PRESENCE_LIST_LIMIT)))
        ).all()
    )
    return rows, total


def users_to_briefs(users: list[User]) -> list[UserBrief]:
    return [UserBrief.model_validate(u) for u in users]
