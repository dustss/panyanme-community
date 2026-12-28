"""岩馆到店打卡记录。"""
from datetime import date, datetime
from decimal import Decimal
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import Date, DateTime, ForeignKey, Numeric, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class GymCheckIn(Base):
    __tablename__ = "gym_check_ins"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "gym_id",
            "utc_date",
            name="uq_gym_check_ins_user_gym_utc_date",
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
    gym_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("gyms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    checked_in_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    utc_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    client_latitude: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(9, 6), nullable=True
    )
    client_longitude: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(9, 6), nullable=True
    )
    distance_m: Mapped[Optional[Decimal]] = mapped_column(Numeric(8, 2), nullable=True)

    user = relationship("User", back_populates="gym_check_ins")
    gym = relationship("Gym", back_populates="check_ins")
