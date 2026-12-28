"""User model. See §4.3 in 需求说明书.md."""
import enum
from datetime import date, datetime
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, Date, DateTime, String, Enum as SQLEnum, text
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class UserRole(str, enum.Enum):
    admin = "admin"
    uploader = "uploader"
    normal = "normal"


class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid4
    )
    username: Mapped[str] = mapped_column(
        String(64), unique=True, nullable=False, index=True
    )
    nickname: Mapped[str] = mapped_column(String(64), nullable=False)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    # 140 字以内的自我介绍：可写社交账号 / 联系方式 / 个性签名等
    # 用 String(140) 让数据库直接帮我们卡上限，前端再做软提示
    bio: Mapped[Optional[str]] = mapped_column(String(140), nullable=True)
    role: Mapped[UserRole] = mapped_column(
        SQLEnum(
            UserRole,
            name="user_role",
            values_callable=lambda x: [e.value for e in x],
        ),
        nullable=False,
        default=UserRole.normal,
    )
    password_hash: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)

    xp_total: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    equipped_avatar_frame_key: Mapped[Optional[str]] = mapped_column(
        String(64), nullable=True
    )
    equipped_title_prefix_key: Mapped[Optional[str]] = mapped_column(
        String(64), nullable=True
    )
    unlocked_cosmetic_keys: Mapped[list] = mapped_column(
        JSONB,
        nullable=False,
        server_default=text("'[]'::jsonb"),
    )
    onboarding_step: Mapped[int] = mapped_column(
        nullable=False, default=0, server_default="0"
    )
    onboarding_completed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    check_in_streak_days: Mapped[int] = mapped_column(
        nullable=False, default=0, server_default="0"
    )
    last_check_in_utc_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    last_seen_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    # 约爬同城可见：最近出现过的城市；`last_city_at` 起一周内可被同城用户看见
    last_city: Mapped[Optional[str]] = mapped_column(
        String(64), nullable=True, index=True
    )
    last_city_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    routes = relationship(
        "Route", back_populates="created_by", foreign_keys="Route.created_by_user_id"
    )
    gyms = relationship(
        "Gym", back_populates="created_by", foreign_keys="Gym.created_by_user_id"
    )
    interactions = relationship(
        "RouteUserInteraction",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    gym_admin_memberships = relationship(
        "GymAdminMembership",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    notifications = relationship(
        "UserNotification",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    notification_preferences = relationship(
        "UserNotificationPreference",
        back_populates="user",
        uselist=False,
        cascade="all, delete-orphan",
    )
    xp_events = relationship(
        "UserXpEvent",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    gym_check_ins = relationship(
        "GymCheckIn",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    activity_events = relationship(
        "UserActivityEvent",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    following_links = relationship(
        "UserFollow",
        foreign_keys="UserFollow.follower_id",
        back_populates="follower",
        cascade="all, delete-orphan",
    )
    follower_links = relationship(
        "UserFollow",
        foreign_keys="UserFollow.following_id",
        back_populates="following",
        cascade="all, delete-orphan",
    )
    guestbook_messages = relationship(
        "GuestbookMessage",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    gym_favorites = relationship(
        "UserGymFavorite",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    challenge_participations = relationship(
        "GymChallengeParticipation",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    achievements = relationship(
        "UserAchievement",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    climbing_plans = relationship(
        "ClimbingPlan",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    climbing_plan_rules = relationship(
        "ClimbingPlanRule",
        back_populates="user",
        cascade="all, delete-orphan",
    )
    oauth_identities = relationship(
        "OAuthIdentity",
        back_populates="user",
        cascade="all, delete-orphan",
    )

    @property
    def has_password(self) -> bool:
        return bool(self.password_hash)

    @property
    def level(self) -> int:
        from app.xp_config import level_from_xp

        return level_from_xp(int(self.xp_total or 0))

    @property
    def onboarding_completed(self) -> bool:
        return self.onboarding_completed_at is not None
