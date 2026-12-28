"""用户关注关系。"""
from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import User, UserFollow


def follower_count(db: Session, user_id: UUID) -> int:
    return int(
        db.execute(
            select(func.count())
            .select_from(UserFollow)
            .where(UserFollow.following_id == user_id)
        ).scalar_one()
        or 0
    )


def following_count(db: Session, user_id: UUID) -> int:
    return int(
        db.execute(
            select(func.count())
            .select_from(UserFollow)
            .where(UserFollow.follower_id == user_id)
        ).scalar_one()
        or 0
    )


def is_following(db: Session, follower_id: UUID, following_id: UUID) -> bool:
    return (
        db.get(UserFollow, (follower_id, following_id)) is not None
    )


def following_id_set(
    db: Session, follower_id: UUID, target_ids: list[UUID]
) -> set[UUID]:
    if not target_ids:
        return set()
    rows = db.execute(
        select(UserFollow.following_id).where(
            UserFollow.follower_id == follower_id,
            UserFollow.following_id.in_(target_ids),
        )
    ).scalars().all()
    return set(rows)


def follow_user(db: Session, follower: User, target: User) -> None:
    if follower.id == target.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "不能关注自己")
    if db.get(UserFollow, (follower.id, target.id)) is not None:
        return
    db.add(UserFollow(follower_id=follower.id, following_id=target.id))
    db.flush()
    from app.services.notification_dispatch import notify_new_follower

    notify_new_follower(db, recipient_id=target.id, follower=follower)


def unfollow_user(db: Session, follower: User, target: User) -> None:
    row = db.get(UserFollow, (follower.id, target.id))
    if row is not None:
        db.delete(row)
