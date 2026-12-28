"""Singleton runtime settings toggled by admin (e.g. vision image guard)."""
from __future__ import annotations

from sqlalchemy import Boolean, CheckConstraint, Integer
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class SiteRuntimeSettings(Base):
    __tablename__ = "site_runtime_settings"
    __table_args__ = (CheckConstraint("id = 1", name="ck_site_runtime_settings_singleton"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    image_guard_enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default="true",
    )
