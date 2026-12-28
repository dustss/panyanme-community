"""Shared account deletion checks and persistence."""
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Gym, Route, User, UserRole


def delete_user_account(db: Session, user: User) -> None:
    """Delete a user row after business-rule checks.

    Raises HTTPException on blocked deletion (admin role, owned gyms/routes).
    """
    if user.role == UserRole.admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "管理员账号不可注销，请联系站点维护者")

    gym_count = db.execute(
        select(func.count(Gym.id)).where(Gym.created_by_user_id == user.id)
    ).scalar_one()
    route_count = db.execute(
        select(func.count(Route.id)).where(Route.created_by_user_id == user.id)
    ).scalar_one()
    if gym_count or route_count:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"你名下仍有 {gym_count} 个岩馆 / {route_count} 条线路，"
            "请先转交或删除后再注销账号",
        )

    db.delete(user)
    db.commit()
