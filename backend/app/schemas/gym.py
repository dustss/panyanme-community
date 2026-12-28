"""Gym DTOs."""
from datetime import datetime
from decimal import Decimal
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import UserBrief
from app.schemas.xp import XpAwardOut


class GymBase(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    city: str = Field(min_length=1, max_length=64)
    description: Optional[str] = Field(default=None, max_length=2000)
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    address: Optional[str] = Field(default=None, max_length=255)
    route_reset_cycle_days: Literal[15, 30, 45, 60, 90] = 30


class GymCreate(GymBase):
    pass


class GymUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    city: Optional[str] = Field(default=None, min_length=1, max_length=64)
    description: Optional[str] = Field(default=None, max_length=2000)
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    address: Optional[str] = Field(default=None, max_length=255)
    route_reset_cycle_days: Optional[Literal[15, 30, 45, 60, 90]] = None


class GymOut(GymBase):
    id: UUID
    created_by: UserBrief
    created_at: datetime
    updated_at: datetime
    gym_admins: List[UserBrief] = Field(default_factory=list)
    viewer_is_gym_admin: bool = False
    follower_count: int = 0
    viewer_is_following: Optional[bool] = None
    xp_award: Optional[XpAwardOut] = None

    model_config = ConfigDict(from_attributes=True)


class GymMapPin(BaseModel):
    """轻量坐标，供地图视野标注。"""

    id: UUID
    name: str
    latitude: float
    longitude: float

    model_config = ConfigDict(from_attributes=True)


class GymFollowActionOut(BaseModel):
    following: bool
    follower_count: int
    xp_award: Optional[XpAwardOut] = None


class GymAdminAddBody(BaseModel):
    user_id: UUID
