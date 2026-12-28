"""攀爬计划 DTO。"""
from datetime import date, datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import GymBrief, UserBrief
from app.schemas.xp import XpAwardOut

PlanTimeSlotLiteral = Literal[
    "slot_1300_1530",
    "slot_1531_1800",
    "slot_1801_plus",
    "custom",
    "morning",
    "afternoon",
    "evening",
]
PlanVisibilityLiteral = Literal["public", "followers", "link_only"]
PlanStatusLiteral = Literal["active", "cancelled", "expired"]


class ClimbingPlanCreate(BaseModel):
    gym_id: UUID
    plan_date: date
    time_slot: PlanTimeSlotLiteral
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None
    note: Optional[str] = Field(default=None, max_length=140)
    visibility: PlanVisibilityLiteral = "public"

    @field_validator("note")
    @classmethod
    def _strip_note(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        s = v.strip()
        return s or None


class ClimbingPlanUpdate(BaseModel):
    plan_date: Optional[date] = None
    time_slot: Optional[PlanTimeSlotLiteral] = None
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None
    note: Optional[str] = Field(default=None, max_length=140)
    visibility: Optional[PlanVisibilityLiteral] = None

    @field_validator("note")
    @classmethod
    def _strip_note(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        s = v.strip()
        return s or None


class ClimbingPlanOut(BaseModel):
    id: UUID
    user_id: UUID
    gym_id: UUID
    plan_date: date
    time_slot: str
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None
    note: Optional[str] = None
    visibility: str
    share_token: Optional[str] = None
    status: str
    plan_group_id: Optional[UUID] = None
    rule_id: Optional[UUID] = None
    time_slot_label: Optional[str] = None
    source: Optional[str] = None  # single | rule
    created_at: datetime
    updated_at: datetime
    user: Optional[UserBrief] = None
    gym: Optional[GymBrief] = None
    is_mine: bool = False
    share_path: Optional[str] = None
    xp_award: Optional[XpAwardOut] = None

    model_config = ConfigDict(from_attributes=True)


class MergePlanGroupRequest(BaseModel):
    plan_ids: list[UUID] = Field(min_length=2)


class ClimbingPlanListResponse(BaseModel):
    items: list[ClimbingPlanOut]
    total: int


class ClimbingPlanGroupOut(BaseModel):
    plan_date: date
    time_slot: str
    starts_at: Optional[datetime] = None
    ends_at: Optional[datetime] = None
    count: int
    plans: list[ClimbingPlanOut]


class GymClimbingPlansGroupedResponse(BaseModel):
    groups: list[ClimbingPlanGroupOut]
    total_plans: int


class FollowingGymPlansItem(BaseModel):
    gym: GymBrief
    groups: list[ClimbingPlanGroupOut]
    total_plans: int


class FollowingGymsClimbingPlansResponse(BaseModel):
    from_date: date
    to_date: date
    days: int
    gyms: list[FollowingGymPlansItem]
    total_plans: int


class ClimbingPlanSuggestionOut(BaseModel):
    user: UserBrief
    plan: ClimbingPlanOut
    reason: str


class ClimbingPlanSuggestionsResponse(BaseModel):
    items: list[ClimbingPlanSuggestionOut]


class CityClimbingPlanSummaryOut(BaseModel):
    gym: GymBrief
    group_count: int
    plan_count: int


class CityClimbingPlansResponse(BaseModel):
    city: str
    items: list[CityClimbingPlanSummaryOut]


class ClimbingPlanRuleCreate(BaseModel):
    gym_id: UUID
    weekday: int = Field(ge=0, le=6)
    time_slot: PlanTimeSlotLiteral
    note: Optional[str] = Field(default=None, max_length=140)
    visibility: PlanVisibilityLiteral = "public"
    weeks_ahead: int = Field(default=4, ge=1, le=8)

    @field_validator("note")
    @classmethod
    def _strip_note(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return v.strip() or None


class ClimbingPlanRuleUpdate(BaseModel):
    gym_id: Optional[UUID] = None
    weekday: Optional[int] = Field(default=None, ge=0, le=6)
    time_slot: Optional[PlanTimeSlotLiteral] = None
    note: Optional[str] = Field(default=None, max_length=140)
    visibility: Optional[PlanVisibilityLiteral] = None
    weeks_ahead: Optional[int] = Field(default=None, ge=1, le=8)
    is_active: Optional[bool] = None

    @field_validator("note")
    @classmethod
    def _strip_note(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return v.strip() or None


class ClimbingPlanRuleOut(BaseModel):
    id: UUID
    user_id: UUID
    gym_id: UUID
    weekday: int
    weekday_label: str
    time_slot: str
    time_slot_label: str
    note: Optional[str] = None
    visibility: str
    weeks_ahead: int
    is_active: bool
    last_generated_through: Optional[date] = None
    created_at: datetime
    updated_at: datetime
    gym: Optional[GymBrief] = None

    model_config = ConfigDict(from_attributes=True)


class ClimbingPlanRuleListResponse(BaseModel):
    items: list[ClimbingPlanRuleOut]
    total: int


class ClimbingPlanTimelineDayOut(BaseModel):
    plan_date: date
    weekday: int
    weekday_label: str
    is_today: bool
    plans: list[ClimbingPlanOut]


class ClimbingPlanTimelineResponse(BaseModel):
    from_date: date
    to_date: date
    days: int
    items: list[ClimbingPlanTimelineDayOut]
    total_plans: int
