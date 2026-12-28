"""关注关系 DTO。"""
from __future__ import annotations

from datetime import datetime
from typing import List

from pydantic import BaseModel, ConfigDict

from app.schemas.user import UserBrief


class FollowUserItem(BaseModel):
    user: UserBrief
    followed_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FollowListResponse(BaseModel):
    items: List[FollowUserItem]
    total: int
    page: int
    page_size: int


class FollowActionOut(BaseModel):
    following: bool
    follower_count: int
    following_count: int
