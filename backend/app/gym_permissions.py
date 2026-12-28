"""Helpers for per-gym administrator (岩馆管理员) checks."""
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import GymAdminMembership, User, UserRole


def user_eligible_for_gym_admin_membership(user: User) -> bool:
    """站点 admin 可治理全站数据，但不担任岩馆馆务（GymAdminMembership）。"""
    return user.role != UserRole.admin


def user_is_gym_admin(db: Session, user_id: UUID, gym_id: UUID) -> bool:
    row = db.execute(
        select(GymAdminMembership.user_id).where(
            GymAdminMembership.gym_id == gym_id,
            GymAdminMembership.user_id == user_id,
        )
    ).first()
    return row is not None


def user_can_delete_gym(gym, user: User) -> bool:
    if user.role == UserRole.admin:
        return True
    return gym.created_by_user_id == user.id


def user_can_edit_gym_metadata(gym, user: User, db: Session) -> bool:
    if user.role == UserRole.admin:
        return True
    if gym.created_by_user_id == user.id:
        return True
    return user_is_gym_admin(db, user.id, gym.id)
