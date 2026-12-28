"""岩馆打卡 DTO。"""
from __future__ import annotations

from datetime import date, datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from app.schemas.climbing_plan import ClimbingPlanOut
from app.schemas.common import GymBrief
from app.schemas.xp import XpAwardOut


class CheckInCoordinates(BaseModel):
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    coord_type: str = Field(
        default="wgs84",
        description="用户坐标系：wgs84=浏览器定位；bd09ll=百度地图或前端已转换坐标",
    )

    @model_validator(mode="after")
    def _coords_both_or_neither(self) -> "CheckInCoordinates":
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("latitude 与 longitude 须同时提供或同时省略")
        return self


class CheckInOut(BaseModel):
    id: UUID
    gym_id: UUID
    checked_in_at: datetime
    utc_date: date
    created: bool = Field(description="本次请求是否新创建打卡记录")
    distance_m: Optional[float] = None
    xp_award: Optional[XpAwardOut] = None


class GymCheckInStatsOut(BaseModel):
    total_check_ins: int = 0
    unique_visitors: int = 0
    check_ins_last_7d: int = 0


class NearbyGymItem(BaseModel):
    gym: GymBrief
    distance_m: float
    checked_in_today: bool = False
    driving_duration_s: Optional[int] = Field(
        default=None,
        description="百度驾车耗时（秒）；仅 sort=driving 且算路成功时有值",
    )
    driving_duration_text: Optional[str] = Field(
        default=None,
        description="百度驾车耗时文案，如「25分钟」",
    )
    driving_distance_m: Optional[int] = Field(
        default=None,
        description="百度驾车路线距离（米）",
    )
    within_im_here_range: bool = Field(
        default=False,
        description="是否在「我在这儿」范围内（1km 或驾车 5 分钟内）",
    )


class NearbyGymsResponse(BaseModel):
    items: List[NearbyGymItem]
    sort: str = Field(
        default="driving",
        description="实际排序方式：driving | distance",
    )


class CheckInStatusOut(BaseModel):
    gym_id: UUID
    checked_in_today: bool
    distance_m: Optional[float] = None
    within_check_in_range: bool = Field(
        default=False,
        description="是否在到店额外奖励距离内（500m）",
    )
    within_im_here_range: bool = Field(
        default=False,
        description="是否在「我在这儿」范围内（1km 或驾车 5 分钟内）",
    )


class ImHereOut(BaseModel):
    check_in: CheckInOut
    plan: Optional[ClimbingPlanOut] = None
    plan_created: bool = False


class UserGymVisitItem(BaseModel):
    gym: GymBrief
    visit_count: int
    last_checked_in_at: datetime


class UserGymVisitsOut(BaseModel):
    total_check_ins: int
    unique_gyms_visited: int
    items: List[UserGymVisitItem]
