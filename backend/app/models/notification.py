"""In-site notifications + per-user channel preferences."""
import enum
from datetime import datetime
from typing import Any, Optional
from uuid import UUID, uuid4

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class NotificationKind(str, enum.Enum):
    gym_admin_promoted = "gym_admin_promoted"
    route_tried = "route_tried"
    route_new_beta = "route_new_beta"
    gym_new_route = "gym_new_route"
    challenge_progress = "challenge_progress"
    challenge_ending = "challenge_ending"
    challenge_completed = "challenge_completed"
    follow_activity = "follow_activity"
    new_follower = "new_follower"
    check_in_streak = "check_in_streak"
    achievement_earned = "achievement_earned"
    site_update = "site_update"
    plan_overlap = "plan_overlap"
    plan_reminder = "plan_reminder"


_KIND_PREF: dict[NotificationKind, str] = {
    NotificationKind.gym_admin_promoted: "allow_gym_admin_promoted",
    NotificationKind.route_tried: "allow_route_tried",
    NotificationKind.route_new_beta: "allow_route_new_beta",
    NotificationKind.gym_new_route: "allow_gym_new_route",
    NotificationKind.challenge_progress: "allow_challenge_progress",
    NotificationKind.challenge_ending: "allow_challenge_ending",
    NotificationKind.challenge_completed: "allow_challenge_completed",
    NotificationKind.follow_activity: "allow_follow_activity",
    NotificationKind.new_follower: "allow_new_follower",
    NotificationKind.check_in_streak: "allow_check_in_streak",
    NotificationKind.achievement_earned: "allow_achievement_earned",
    NotificationKind.site_update: "allow_site_update",
    NotificationKind.plan_overlap: "allow_plan_overlap",
    NotificationKind.plan_reminder: "allow_plan_reminder",
}


class UserNotificationPreference(Base):
    """One row per user; created lazily on first read or first outbound notify."""

    __tablename__ = "user_notification_preferences"

    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    allow_gym_admin_promoted: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_route_tried: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    allow_route_new_beta: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_gym_new_route: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_challenge_progress: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_challenge_ending: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_challenge_completed: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_follow_activity: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_new_follower: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_check_in_streak: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_achievement_earned: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_site_update: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_plan_overlap: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    allow_plan_reminder: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )

    user = relationship("User", back_populates="notification_preferences")


class UserNotification(Base):
    __tablename__ = "user_notifications"

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid4
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    kind: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    payload: Mapped[Optional[dict[str, Any]]] = mapped_column(JSONB, nullable=True)
    read_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    user = relationship("User", back_populates="notifications")

    @staticmethod
    def pref_field_for_kind(kind: NotificationKind) -> str:
        return _KIND_PREF[kind]
