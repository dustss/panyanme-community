"""同城出现 DTO。"""
from __future__ import annotations

from typing import List, Optional

from pydantic import BaseModel, Field

from app.schemas.common import UserBrief


class CityPresenceRequest(BaseModel):
    city: str = Field(..., min_length=1, max_length=64)


class CityPresenceOut(BaseModel):
    city: str
    visible_days: int = 7


class CityActiveUsersResponse(BaseModel):
    city: str
    visible_days: int = 7
    total: int = 0
    items: List[UserBrief] = Field(default_factory=list)
    viewer_city: Optional[str] = None
