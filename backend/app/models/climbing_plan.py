"""用户攀爬计划（约爬）。"""
import enum
from datetime import date, datetime
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import Date, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class PlanTimeSlot(str, enum.Enum):
    slot_1300_1530 = "slot_1300_1530"
    slot_1531_1800 = "slot_1531_1800"
    slot_1801_plus = "slot_1801_plus"
    custom = "custom"
    # legacy（历史数据兼容）
    morning = "morning"
    afternoon = "afternoon"
    evening = "evening"


class PlanVisibility(str, enum.Enum):
    public = "public"
    followers = "followers"
    link_only = "link_only"


class PlanStatus(str, enum.Enum):
    active = "active"
    cancelled = "cancelled"
    expired = "expired"


class ClimbingPlan(Base, TimestampMixin):
    __tablename__ = "climbing_plans"
    __table_args__ = (
        UniqueConstraint("share_token", name="uq_climbing_plans_share_token"),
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
    gym_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("gyms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    plan_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    time_slot: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    starts_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    ends_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    note: Mapped[Optional[str]] = mapped_column(String(140), nullable=True)
    visibility: Mapped[str] = mapped_column(
        String(16), nullable=False, default=PlanVisibility.public.value, index=True
    )
    share_token: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(
        String(16), nullable=False, default=PlanStatus.active.value, index=True
    )
    plan_group_id: Mapped[Optional[UUID]] = mapped_column(
        PG_UUID(as_uuid=True), nullable=True, index=True
    )
    reminder_sent_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    rule_id: Mapped[Optional[UUID]] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("climbing_plan_rules.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    user = relationship("User", back_populates="climbing_plans")
    gym = relationship("Gym", back_populates="climbing_plans")
    rule = relationship("ClimbingPlanRule", back_populates="generated_plans")
