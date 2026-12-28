"""用户活动时间轴事件（幂等 dedupe_key）。"""
import enum
from datetime import datetime
from typing import Any, Optional
from uuid import UUID, uuid4

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class ActivityKind(str, enum.Enum):
    gym_check_in = "gym_check_in"
    gym_created = "gym_created"
    route_created = "route_created"
    route_completed = "route_completed"
    route_tried = "route_tried"
    route_beta = "route_beta"
    climbing_plan_created = "climbing_plan_created"


class UserActivityEvent(Base):
    __tablename__ = "user_activity_events"
    __table_args__ = (
        UniqueConstraint("user_id", "dedupe_key", name="uq_user_activity_events_user_dedupe"),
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
    kind: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        index=True,
    )
    payload: Mapped[Optional[dict[str, Any]]] = mapped_column(JSONB, nullable=True)
    dedupe_key: Mapped[str] = mapped_column(String(256), nullable=False)

    user = relationship("User", back_populates="activity_events")
