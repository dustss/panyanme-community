"""Gym model. See §4.1 in 需求说明书.md."""
from decimal import Decimal
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Numeric, String, Text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class Gym(Base, TimestampMixin):
    __tablename__ = "gyms"
    __table_args__ = (
        CheckConstraint(
            "route_reset_cycle_days IN (15, 30, 45, 60, 90)",
            name="ck_gyms_route_reset_cycle_days",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid4
    )
    name: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    city: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    latitude: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(9, 6), nullable=True
    )
    longitude: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(9, 6), nullable=True
    )
    address: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    route_reset_cycle_days: Mapped[int] = mapped_column(
        nullable=False, default=30, server_default="30"
    )
    created_by_user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    created_by = relationship(
        "User", back_populates="gyms", foreign_keys=[created_by_user_id]
    )
    routes = relationship(
        "Route",
        back_populates="gym",
        cascade="all, delete-orphan",
    )
    admin_memberships = relationship(
        "GymAdminMembership",
        back_populates="gym",
        cascade="all, delete-orphan",
    )
    check_ins = relationship(
        "GymCheckIn",
        back_populates="gym",
        cascade="all, delete-orphan",
    )
    challenges = relationship(
        "GymChallenge",
        back_populates="gym",
        cascade="all, delete-orphan",
    )
    favorited_by = relationship(
        "UserGymFavorite",
        back_populates="gym",
        cascade="all, delete-orphan",
    )
    climbing_plans = relationship(
        "ClimbingPlan",
        back_populates="gym",
        cascade="all, delete-orphan",
    )
    climbing_plan_rules = relationship(
        "ClimbingPlanRule",
        back_populates="gym",
        cascade="all, delete-orphan",
    )
