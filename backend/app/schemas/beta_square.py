"""Beta 广场 feed DTOs."""
from __future__ import annotations

from datetime import datetime
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.beta_media import BetaMediaOut
from app.schemas.common import UserBrief

BetaVoteChoiceLiteral = Literal["like", "dislike"]


class BetaSquareItemOut(BaseModel):
    route_id: UUID
    beta_author: UserBrief
    comment: str
    updated_at: datetime
    video: BetaMediaOut
    route_title: str
    route_difficulty: str
    gym_name: str
    gym_city: str
    like_count: int = 0
    dislike_count: int = 0
    viewer_vote: Optional[BetaVoteChoiceLiteral] = None
    viewer_is_following: Optional[bool] = None


class BetaSquareFeedResponse(BaseModel):
    items: List[BetaSquareItemOut] = Field(default_factory=list)
