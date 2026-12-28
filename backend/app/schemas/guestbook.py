"""全站留言墙 DTO。"""
from datetime import datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import UserBrief


class GuestbookCreate(BaseModel):
    body: str = Field(min_length=1, max_length=500)

    @field_validator("body")
    @classmethod
    def _strip_control_chars(cls, v: str) -> str:
        cleaned = "".join(c for c in v if c == "\n" or c == "\t" or ord(c) >= 0x20)
        cleaned = cleaned.strip()
        if not cleaned:
            raise ValueError("留言不能为空")
        return cleaned


class GuestbookMessageOut(BaseModel):
    id: UUID
    body: str
    created_at: datetime
    author: UserBrief
    viewer_is_following: Optional[bool] = Field(
        default=None,
        description="当前登录用户是否已关注作者；未登录或本人留言为 null",
    )
    viewer_can_delete: bool = False
    like_count: int = Field(default=0, ge=0)
    viewer_has_liked: Optional[bool] = Field(
        default=None,
        description="当前登录用户是否已点赞；未登录为 null",
    )


class GuestbookLikeUpsert(BaseModel):
    liked: bool


class GuestbookLikeOut(BaseModel):
    like_count: int = Field(ge=0)
    viewer_has_liked: bool


class GuestbookListResponse(BaseModel):
    items: List[GuestbookMessageOut]
    total: int
    page: int
    page_size: int
