"""Beta comment media assets (images or short video), stored in GCS or local fallback."""
from __future__ import annotations

import enum
from datetime import datetime
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import BigInteger, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class BetaMediaKind(str, enum.Enum):
    image = "image"
    video = "video"


class BetaMediaStatus(str, enum.Enum):
    pending = "pending"
    ready = "ready"
    failed = "failed"


class BetaMediaAsset(Base):
    __tablename__ = "beta_media_assets"

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    route_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("routes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    kind: Mapped[BetaMediaKind] = mapped_column(String(16), nullable=False)
    status: Mapped[BetaMediaStatus] = mapped_column(
        String(16), nullable=False, default=BetaMediaStatus.pending
    )
    object_key: Mapped[str] = mapped_column(String(512), nullable=False)
    public_url: Mapped[Optional[str]] = mapped_column(String(2048), nullable=True)
    thumb_url: Mapped[Optional[str]] = mapped_column(String(2048), nullable=True)
    mime_type: Mapped[str] = mapped_column(String(128), nullable=False)
    byte_size: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    duration_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    completed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # 归属某条 Beta 帖；旧数据回填后非空。上传草稿阶段可为 null。
    beta_post_id: Mapped[Optional[UUID]] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("route_beta_posts.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    user = relationship("User")
    route = relationship("Route")
    beta_post = relationship("RouteBetaPost")
