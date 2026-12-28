"""岩馆挑战与参与记录。"""
import enum
from datetime import datetime
from typing import Any, Optional
from uuid import UUID, uuid4

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class ChallengeType(str, enum.Enum):
    check_in_count = "check_in_count"
    route_completed_count = "route_completed_count"
    distinct_holds_colors = "distinct_holds_colors"
    routes_uploaded_liked = "routes_uploaded_liked"
    beta_count = "beta_count"


class ChallengeStatus(str, enum.Enum):
    draft = "draft"
    active = "active"
    ended = "ended"


class GymChallenge(Base, TimestampMixin):
    __tablename__ = "gym_challenges"

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid4
    )
    gym_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("gyms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    challenge_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    rules_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default="{}"
    )
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default=ChallengeStatus.active.value, index=True
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    xp_reward: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    created_by_user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    gym = relationship("Gym", back_populates="challenges")
    created_by = relationship("User", foreign_keys=[created_by_user_id])
    participations = relationship(
        "GymChallengeParticipation",
        back_populates="challenge",
        cascade="all, delete-orphan",
    )


class GymChallengeParticipation(Base):
    __tablename__ = "gym_challenge_participations"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "challenge_id",
            name="uq_gym_challenge_participations_user_challenge",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid4
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    challenge_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("gym_challenges.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    progress_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default="{}"
    )
    current_value: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    target_value: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    completed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    user = relationship("User", back_populates="challenge_participations")
    challenge = relationship("GymChallenge", back_populates="participations")
