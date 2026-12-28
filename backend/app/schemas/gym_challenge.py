"""岩馆挑战 DTO。"""
from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.xp import XpAwardOut


class ChallengeRulesIn(BaseModel):
    target_count: int = Field(default=1, ge=1, le=500)
    difficulties: Optional[list[str]] = None
    min_likes: Optional[int] = Field(default=None, ge=1, le=1000)


class GymChallengeCreate(BaseModel):
    title: str = Field(min_length=1, max_length=128)
    description: Optional[str] = Field(default=None, max_length=2000)
    challenge_type: str = Field(
        description="check_in_count | route_completed_count | distinct_holds_colors | routes_uploaded_liked | beta_count"
    )
    rules: ChallengeRulesIn
    starts_at: datetime
    ends_at: datetime
    xp_reward: int = Field(default=50, ge=0, le=500)


class GymChallengeUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=128)
    description: Optional[str] = None
    status: Optional[str] = None
    ends_at: Optional[datetime] = None
    xp_reward: Optional[int] = Field(default=None, ge=0, le=500)


class ChallengeParticipationOut(BaseModel):
    challenge_id: UUID
    current_value: int
    target_value: int
    progress_json: dict[str, Any]
    completed_at: Optional[datetime] = None
    joined_at: datetime
    percent: float = 0.0


class GymChallengeOut(BaseModel):
    id: UUID
    gym_id: UUID
    title: str
    description: Optional[str] = None
    challenge_type: str
    rules_json: dict[str, Any]
    status: str
    starts_at: datetime
    ends_at: datetime
    xp_reward: int
    created_by_user_id: UUID
    created_at: datetime
    participation: Optional[ChallengeParticipationOut] = None
    participant_count: int = 0


class GymChallengeListResponse(BaseModel):
    items: list[GymChallengeOut]


class GymOpsStatsOut(BaseModel):
    check_ins_last_7d: int
    unique_check_ins_last_7d: int
    active_routes: int
    completions_last_7d: int
    betas_last_7d: int
    challenge_participants_active: int


class OnboardingTaskOut(BaseModel):
    key: str
    title: str
    description: str
    done: bool


class OnboardingStatusOut(BaseModel):
    completed: bool
    ready_to_claim: bool = False
    step: int
    total_steps: int
    next_step: Optional[int] = None
    tasks: list[OnboardingTaskOut] = []
    suggested_route_id: Optional[UUID] = None
    favorite_gym_id: Optional[UUID] = None
    xp_award: Optional[XpAwardOut] = None


class OnboardingAdvanceRequest(BaseModel):
    action: str
    gym_id: Optional[UUID] = None
    route_id: Optional[UUID] = None


class UserAchievementOut(BaseModel):
    achievement_key: str
    title: str
    description: Optional[str] = None
    earned_at: datetime

    model_config = ConfigDict(from_attributes=True)
