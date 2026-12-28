"""纯题目投稿所用的系统岩馆（解耦题库供给与真实岩馆飞轮）。"""
from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Gym, User, UserRole

PUZZLE_GYM_NAME = "脑攀投稿"
PUZZLE_GYM_CITY = "题库"


def ensure_puzzle_submission_gym(db: Session) -> Gym:
    """幂等返回系统「脑攀投稿」馆；不存在则创建。"""
    existing = db.execute(
        select(Gym).where(Gym.name == PUZZLE_GYM_NAME, Gym.city == PUZZLE_GYM_CITY)
    ).scalar_one_or_none()
    if existing:
        return existing

    owner = db.execute(
        select(User).where(User.role == UserRole.admin).order_by(User.created_at.asc())
    ).scalar_one_or_none()
    if owner is None:
        owner = db.execute(select(User).order_by(User.created_at.asc())).scalar_one_or_none()
    if owner is None:
        raise RuntimeError("无法创建脑攀投稿馆：数据库中没有任何用户")

    gym = Gym(
        name=PUZZLE_GYM_NAME,
        description="纯题目投稿专用虚拟岩馆：不要求到场，只贡献岩壁照片与岩点标注。",
        city=PUZZLE_GYM_CITY,
        latitude=Decimal("0"),
        longitude=Decimal("0"),
        address=None,
        route_reset_cycle_days=90,
        created_by_user_id=owner.id,
    )
    db.add(gym)
    db.flush()
    return gym


def is_puzzle_submission_gym(gym: Gym | None) -> bool:
    if gym is None:
        return False
    return gym.name == PUZZLE_GYM_NAME and gym.city == PUZZLE_GYM_CITY
