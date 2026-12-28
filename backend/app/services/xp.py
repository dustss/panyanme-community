"""经验发放（幂等）与等级解锁。"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID, uuid4

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models import User, UserXpEvent
from app.xp_config import (
    XP_DAILY_TOTAL_CAP,
    cosmetics_unlocked_between_levels,
    level_from_xp,
)


def _utc_day_start() -> datetime:
    now = datetime.now(timezone.utc)
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


def _xp_granted_today_sum(db: Session, user_id: UUID) -> int:
    start = _utc_day_start()
    total = db.execute(
        select(func.coalesce(func.sum(UserXpEvent.xp_delta), 0)).where(
            UserXpEvent.user_id == user_id,
            UserXpEvent.created_at >= start,
        )
    ).scalar_one()
    return int(total or 0)


@dataclass(frozen=True)
class XpAwardResult:
    granted: bool
    delta: int
    xp_total: int
    old_level: int
    new_level: int
    leveled_up: bool
    new_cosmetic_keys: tuple[str, ...]


def merge_xp_award_results(awards: list[XpAwardResult]) -> Optional["XpAwardOut"]:
    """将同一请求内多次 grant 合并为一条前端反馈。"""
    granted_list = [a for a in awards if a.granted]
    if not granted_list:
        return None
    from app.schemas.xp import XpAwardOut

    delta = sum(a.delta for a in granted_list)
    first = granted_list[0]
    last = granted_list[-1]
    cos: list[str] = []
    for a in granted_list:
        cos.extend(a.new_cosmetic_keys)
    cos = list(dict.fromkeys(cos))
    return XpAwardOut(
        granted=True,
        delta=delta,
        total=last.xp_total,
        old_level=first.old_level,
        new_level=last.new_level,
        leveled_up=any(a.leveled_up for a in granted_list),
        new_cosmetic_keys=cos,
    )


def grant_xp(
    db: Session,
    *,
    user_id: UUID,
    action: str,
    dedupe_key: str,
    xp_delta: int,
    ref_route_id: Optional[UUID] = None,
    ref_gym_id: Optional[UUID] = None,
) -> XpAwardResult:
    if xp_delta <= 0:
        u = db.get(User, user_id)
        if u is None:
            return XpAwardResult(
                granted=False,
                delta=0,
                xp_total=0,
                old_level=1,
                new_level=1,
                leveled_up=False,
                new_cosmetic_keys=(),
            )
        lv = level_from_xp(int(u.xp_total or 0))
        return XpAwardResult(
            granted=False,
            delta=0,
            xp_total=int(u.xp_total or 0),
            old_level=lv,
            new_level=lv,
            leveled_up=False,
            new_cosmetic_keys=(),
        )

    u = db.get(User, user_id)
    if u is None:
        return XpAwardResult(
            granted=False,
            delta=0,
            xp_total=0,
            old_level=1,
            new_level=1,
            leveled_up=False,
            new_cosmetic_keys=(),
        )

    old_xp = int(u.xp_total or 0)
    old_level = level_from_xp(old_xp)

    effective_delta = int(xp_delta)
    if XP_DAILY_TOTAL_CAP > 0:
        today_sum = _xp_granted_today_sum(db, user_id)
        room = XP_DAILY_TOTAL_CAP - today_sum
        if room <= 0:
            db.refresh(u)
            lv = level_from_xp(int(u.xp_total or 0))
            return XpAwardResult(
                granted=False,
                delta=0,
                xp_total=int(u.xp_total or 0),
                old_level=lv,
                new_level=lv,
                leveled_up=False,
                new_cosmetic_keys=(),
            )
        effective_delta = min(effective_delta, room)
    if effective_delta <= 0:
        db.refresh(u)
        lv = level_from_xp(int(u.xp_total or 0))
        return XpAwardResult(
            granted=False,
            delta=0,
            xp_total=int(u.xp_total or 0),
            old_level=lv,
            new_level=lv,
            leveled_up=False,
            new_cosmetic_keys=(),
        )

    ins = (
        pg_insert(UserXpEvent)
        .values(
            id=uuid4(),
            user_id=user_id,
            action=action,
            dedupe_key=dedupe_key,
            xp_delta=effective_delta,
            ref_route_id=ref_route_id,
            ref_gym_id=ref_gym_id,
        )
        .on_conflict_do_nothing(constraint="uq_user_xp_events_user_dedupe")
        .returning(UserXpEvent.id)
    )
    inserted_id = db.execute(ins).scalar_one_or_none()
    if inserted_id is None:
        db.refresh(u)
        lv = level_from_xp(int(u.xp_total or 0))
        return XpAwardResult(
            granted=False,
            delta=0,
            xp_total=int(u.xp_total or 0),
            old_level=lv,
            new_level=lv,
            leveled_up=False,
            new_cosmetic_keys=(),
        )

    db.execute(
        update(User)
        .where(User.id == user_id)
        .values(xp_total=User.xp_total + effective_delta)
    )
    db.flush()
    db.refresh(u)
    new_xp = int(u.xp_total or 0)
    new_level = level_from_xp(new_xp)
    new_cos = cosmetics_unlocked_between_levels(old_level, new_level)

    if new_cos:
        existing: list[Any] = list(u.unlocked_cosmetic_keys or [])
        merged = list(dict.fromkeys(existing + new_cos))
        u.unlocked_cosmetic_keys = merged

    return XpAwardResult(
        granted=True,
        delta=effective_delta,
        xp_total=new_xp,
        old_level=old_level,
        new_level=new_level,
        leveled_up=new_level > old_level,
        new_cosmetic_keys=tuple(new_cos),
    )


def user_route_quota_bonus(db: Session, user: User) -> int:
    from app.xp_config import extra_daily_routes_for_level

    db.refresh(user, attribute_names=["xp_total"])
    return extra_daily_routes_for_level(level_from_xp(int(user.xp_total or 0)))


def user_gym_quota_bonus(db: Session, user: User) -> int:
    from app.xp_config import extra_daily_gyms_for_level

    db.refresh(user, attribute_names=["xp_total"])
    return extra_daily_gyms_for_level(level_from_xp(int(user.xp_total or 0)))
