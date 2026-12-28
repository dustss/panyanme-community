"""关注动态：岩友互动 + 关注岩馆线路更新。"""
from __future__ import annotations

from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import GymBrief, UserBrief
from app.schemas.interaction import RouteMini


class FollowingFeedItemOut(BaseModel):
    id: str
    source: Literal["user", "gym"]
    kind: str
    occurred_at: datetime
    actor: Optional[UserBrief] = None
    payload: Optional[dict] = None

    model_config = ConfigDict(from_attributes=True)


class FollowingFeedSuggestionsOut(BaseModel):
    recent_gyms: List[GymBrief] = Field(default_factory=list)
    recent_routes: List[RouteMini] = Field(default_factory=list)


class FollowingFeedResponse(BaseModel):
    items: List[FollowingFeedItemOut]
    total: int
    page: int
    page_size: int
    following_user_count: int = 0
    following_gym_count: int = 0
    following_gyms: List[GymBrief] = Field(default_factory=list)
    following_users: List[UserBrief] = Field(default_factory=list)
    suggestions: Optional[FollowingFeedSuggestionsOut] = None
