"""Beta media DTOs."""
from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


BetaMediaKindLiteral = Literal["image", "video"]


class BetaMediaSessionCreate(BaseModel):
    route_id: UUID
    kind: BetaMediaKindLiteral
    filename: str = Field(min_length=1, max_length=255)
    content_type: str = Field(min_length=3, max_length=128)
    byte_size: int = Field(ge=1)
    duration_ms: Optional[int] = Field(default=None, ge=0)
    sort_order: int = Field(default=0, ge=0, le=3)


class BetaMediaSessionOut(BaseModel):
    asset_id: UUID
    upload_url: str
    upload_headers: dict[str, str] = Field(default_factory=dict)
    expires_in: int
    # True = 经后端 upload-local；False = 浏览器对 upload_url 直 PUT（OSS/GCS）。
    uses_local_upload: bool = True
    uses_server_upload: bool = False


class BetaMediaOut(BaseModel):
    id: UUID
    kind: BetaMediaKindLiteral
    public_url: str
    thumb_url: Optional[str] = None
    mime_type: str
    byte_size: Optional[int] = None
    duration_ms: Optional[int] = None
    sort_order: int = 0

    model_config = ConfigDict(from_attributes=True)


class BetaMediaCompleteOut(BaseModel):
    status: Literal["ready", "processing"] = "ready"
    asset: Optional[BetaMediaOut] = None
    detail: Optional[str] = None


class BetaMediaSessionStatusOut(BaseModel):
    status: Literal["pending", "processing", "ready", "failed"]
    asset: Optional[BetaMediaOut] = None
    detail: Optional[str] = None
