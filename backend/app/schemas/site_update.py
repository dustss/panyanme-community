"""Site update announcement DTOs."""
from __future__ import annotations

from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, Field


class SiteUpdateCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=8000)
    version_label: Optional[str] = Field(default=None, max_length=64)


class SiteUpdateOut(BaseModel):
    id: UUID
    title: str
    body: str
    version_label: Optional[str] = None
    published_by_username: Optional[str] = None
    recipient_count: int
    published_at: datetime

    model_config = {"from_attributes": True}


class SiteUpdateListResponse(BaseModel):
    items: list[SiteUpdateOut]
    total: int
    page: int
    page_size: int


class SiteUpdatePublishOut(BaseModel):
    announcement: SiteUpdateOut
    recipient_count: int
