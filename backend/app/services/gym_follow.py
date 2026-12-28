"""岩馆关注（复用 user_gym_favorites 表）。"""
from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Gym, User, UserGymFavorite


def gym_follower_count(db: Session, gym_id: UUID) -> int:
    return int(
        db.execute(
            select(func.count())
            .select_from(UserGymFavorite)
            .where(UserGymFavorite.gym_id == gym_id)
        ).scalar_one()
        or 0
    )


def is_following_gym(db: Session, user_id: UUID, gym_id: UUID) -> bool:
    return (
        db.execute(
            select(UserGymFavorite.id).where(
                UserGymFavorite.user_id == user_id,
                UserGymFavorite.gym_id == gym_id,
            )
        ).first()
        is not None
    )


def follow_gym(db: Session, user: User, gym: Gym) -> None:
    if is_following_gym(db, user.id, gym.id):
        return
    db.add(UserGymFavorite(user_id=user.id, gym_id=gym.id))
    db.flush()


def unfollow_gym(db: Session, user: User, gym: Gym) -> None:
    row = db.execute(
        select(UserGymFavorite).where(
            UserGymFavorite.user_id == user.id,
            UserGymFavorite.gym_id == gym.id,
        )
    ).scalar_one_or_none()
    if row is not None:
        db.delete(row)


def require_gym(db: Session, gym_id: UUID) -> Gym:
    gym = db.get(Gym, gym_id)
    if gym is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")
    return gym
