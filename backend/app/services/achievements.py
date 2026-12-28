"""成就徽章发放。"""
from __future__ import annotations

from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models import RouteUserInteraction, User, UserAchievement
from app.services.notification_dispatch import notify_achievement_earned

_CATALOG: dict[str, tuple[str, str]] = {
    "first_send": ("初出茅庐", "完成第一条线路"),
    "beta_mentor_10": ("Beta 导师", "累计为 10 条线写下 Beta"),
    "completions_50": ("百线攀登", "累计完攀 50 条线"),
    "check_in_streak_7": ("周周到店", "连续 7 天打卡岩馆"),
    "challenge_5": ("挑战达人", "完成 5 个岩馆挑战"),
}


def _grant(
    db: Session, *, user_id: UUID, key: str
) -> UserAchievement | None:
    if key not in _CATALOG:
        return None
    title, desc = _CATALOG[key]
    stmt = (
        pg_insert(UserAchievement)
        .values(
            id=uuid4(),
            user_id=user_id,
            achievement_key=key,
            title=title,
            description=desc,
        )
        .on_conflict_do_nothing(constraint="uq_user_achievements_user_key")
        .returning(UserAchievement.id)
    )
    inserted_id = db.execute(stmt).scalar_one_or_none()
    if inserted_id is None:
        return None
    row = db.get(UserAchievement, inserted_id)
    if row is None:
        return None
    notify_achievement_earned(db, user_id=user_id, achievement=row)
    return row


def check_achievements_after_completion(db: Session, *, user_id: UUID) -> None:
    total = db.execute(
        select(func.count())
        .select_from(RouteUserInteraction)
        .where(
            RouteUserInteraction.user_id == user_id,
            RouteUserInteraction.completed.is_(True),
        )
    ).scalar_one()
    n = int(total or 0)
    if n >= 1:
        _grant(db, user_id=user_id, key="first_send")
    if n >= 50:
        _grant(db, user_id=user_id, key="completions_50")


def check_achievements_after_beta(db: Session, *, user_id: UUID) -> None:
    total = db.execute(
        select(func.count(func.distinct(RouteUserInteraction.route_id)))
        .where(
            RouteUserInteraction.user_id == user_id,
            RouteUserInteraction.comment.isnot(None),
        )
    ).scalar_one()
    if int(total or 0) >= 10:
        _grant(db, user_id=user_id, key="beta_mentor_10")


def check_achievements_after_check_in(db: Session, *, user: User) -> None:
    if int(user.check_in_streak_days or 0) >= 7:
        _grant(db, user_id=user.id, key="check_in_streak_7")


def check_achievements_after_challenge(db: Session, *, user_id: UUID) -> None:
    from app.models import GymChallengeParticipation

    total = db.execute(
        select(func.count())
        .select_from(GymChallengeParticipation)
        .where(
            GymChallengeParticipation.user_id == user_id,
            GymChallengeParticipation.completed_at.isnot(None),
        )
    ).scalar_one()
    if int(total or 0) >= 5:
        _grant(db, user_id=user_id, key="challenge_5")
