"""Admin governance DTOs."""
from datetime import datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models import UserRole
from app.schemas.common import GymBrief


class AdminUserItem(BaseModel):
    id: UUID
    username: str
    nickname: str
    avatar_url: Optional[str] = None
    role: UserRole
    created_at: datetime
    last_seen_at: Optional[datetime] = None
    gym_count: int = 0
    route_count: int = 0
    administered_gyms: List[GymBrief] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


class AdminUserListResponse(BaseModel):
    items: List[AdminUserItem]
    total: int
    page: int
    page_size: int


class AdminUserRoleUpdate(BaseModel):
    role: UserRole
