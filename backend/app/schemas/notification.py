"""Pydantic models for in-site notifications API."""
from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

from app.models.notification import NotificationKind


class NotificationOut(BaseModel):
    id: UUID
    kind: NotificationKind
    title: str
    body: Optional[str] = None
    payload: Optional[dict[str, Any]] = None
    read_at: Optional[datetime] = None
    created_at: datetime

    model_config = {"from_attributes": True}

    @field_validator("kind", mode="before")
    @classmethod
    def _coerce_kind(cls, v: object) -> object:
        if isinstance(v, str):
            return NotificationKind(v)
        return v


class NotificationListResponse(BaseModel):
    items: list[NotificationOut]
    total: int
    unread_count: int
    page: int
    page_size: int


class NotificationReadPatch(BaseModel):
    read: bool = Field(description="true 标记为已读；false 标记为未读")


class NotificationPreferencesOut(BaseModel):
    allow_gym_admin_promoted: bool
    allow_route_tried: bool
    allow_route_new_beta: bool
    allow_gym_new_route: bool
    allow_challenge_progress: bool = True
    allow_challenge_ending: bool = True
    allow_challenge_completed: bool = True
    allow_follow_activity: bool = True
    allow_new_follower: bool = True
    allow_check_in_streak: bool = True
    allow_achievement_earned: bool = True
    allow_site_update: bool = True
    allow_plan_overlap: bool = True
    allow_plan_reminder: bool = True

    model_config = {"from_attributes": True}


class NotificationPreferencesPatch(BaseModel):
    allow_gym_admin_promoted: Optional[bool] = None
    allow_route_tried: Optional[bool] = None
    allow_route_new_beta: Optional[bool] = None
    allow_gym_new_route: Optional[bool] = None
    allow_challenge_progress: Optional[bool] = None
    allow_challenge_ending: Optional[bool] = None
    allow_challenge_completed: Optional[bool] = None
    allow_follow_activity: Optional[bool] = None
    allow_new_follower: Optional[bool] = None
    allow_check_in_streak: Optional[bool] = None
    allow_achievement_earned: Optional[bool] = None
    allow_site_update: Optional[bool] = None
    allow_plan_overlap: Optional[bool] = None
    allow_plan_reminder: Optional[bool] = None
