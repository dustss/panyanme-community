"""Shared brief DTOs used across schemas (keeps user ↔ gym imports acyclic)."""
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class UserBrief(BaseModel):
    """Compact user snippet for embedding in other responses."""
    id: UUID
    username: str
    nickname: str
    avatar_url: Optional[str] = None
    level: int = 1
    equipped_avatar_frame_key: Optional[str] = None
    equipped_title_prefix_key: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class GymBrief(BaseModel):
    id: UUID
    name: str
    city: str

    model_config = ConfigDict(from_attributes=True)
