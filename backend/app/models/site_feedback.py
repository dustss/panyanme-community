"""用户提交的网站问题反馈（管理员在后台查看）。"""
from __future__ import annotations

import enum
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import Enum as SQLEnum, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class FeedbackStatus(str, enum.Enum):
    open = "open"
    resolved = "resolved"


class SiteFeedback(Base, TimestampMixin):
    __tablename__ = "site_feedback"

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    category: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    subject: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[FeedbackStatus] = mapped_column(
        SQLEnum(
            FeedbackStatus,
            name="site_feedback_status_enum",
            values_callable=lambda x: [e.value for e in x],
        ),
        nullable=False,
        default=FeedbackStatus.open,
        index=True,
    )

    user = relationship("User", foreign_keys=[user_id])
