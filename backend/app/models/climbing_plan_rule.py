"""用户重复攀爬计划规则（每周固定）。"""
from datetime import date
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import Boolean, Date, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class ClimbingPlanRule(Base, TimestampMixin):
    __tablename__ = "climbing_plan_rules"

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
    weekday: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    time_slot: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[Optional[str]] = mapped_column(String(140), nullable=True)
    visibility: Mapped[str] = mapped_column(String(16), nullable=False, default="public")
    weeks_ahead: Mapped[int] = mapped_column(Integer, nullable=False, default=4)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    last_generated_through: Mapped[Optional[date]] = mapped_column(Date, nullable=True)

    user = relationship("User", back_populates="climbing_plan_rules")
    gym = relationship("Gym", back_populates="climbing_plan_rules")
    generated_plans = relationship(
        "ClimbingPlan",
        back_populates="rule",
        cascade="all, delete-orphan",
    )
