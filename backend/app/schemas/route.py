"""Route DTOs."""
from datetime import datetime
from typing import Any, List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models import Difficulty, HoldsColor, RouteStatus
from app.schemas.common import GymBrief
from app.schemas.interaction import InteractionOut
from app.schemas.user import UserBrief
from app.schemas.xp import XpAwardOut


class RouteHoldIn(BaseModel):
    """上传时随线路一并落库的逐岩点几何（归一化 0–1）。"""

    ordinal: int = Field(ge=1, le=200)
    polygon: List[List[float]] = Field(min_length=3)
    cx: float = Field(ge=0, le=1)
    cy: float = Field(ge=0, le=1)
    bbox_x: float = Field(ge=0, le=1)
    bbox_y: float = Field(ge=0, le=1)
    bbox_w: float = Field(ge=0, le=1)
    bbox_h: float = Field(ge=0, le=1)
    area_frac: float = Field(ge=0, le=1)
    role: Literal["normal", "start", "finish"] = "normal"
    rle: Optional[dict[str, Any]] = None

    @field_validator("polygon")
    @classmethod
    def _poly_points(cls, v: List[List[float]]) -> List[List[float]]:
        out: List[List[float]] = []
        for pt in v:
            if len(pt) < 2:
                raise ValueError("polygon point needs x,y")
            x, y = float(pt[0]), float(pt[1])
            out.append([round(min(1.0, max(0.0, x)), 5), round(min(1.0, max(0.0, y)), 5)])
        return out


class RouteCreate(BaseModel):
    gym_id: Optional[UUID] = None
    title: Optional[str] = Field(default=None, max_length=128)
    description: Optional[str] = Field(default=None, max_length=4000)
    difficulty: Difficulty
    setter_name: Optional[str] = Field(default=None, max_length=64)
    holds_color: Optional[HoldsColor] = None
    status: RouteStatus = RouteStatus.active
    image_url: str = Field(min_length=1, max_length=512)
    image_thumb_url: Optional[str] = Field(default=None, max_length=512)
    source_image_url: Optional[str] = Field(default=None, max_length=512)
    source_image_thumb_url: Optional[str] = Field(default=None, max_length=512)
    is_beginner_friendly: bool = False
    extra_image_urls: List[str] = Field(default_factory=list, max_length=8)
    # SAM 点选的逐岩点；有则写入 route_holds，供脑攀直接使用
    holds: List[RouteHoldIn] = Field(default_factory=list, max_length=80)
    # True：纯题目投稿（挂到系统「脑攀投稿」馆，默认归档可见）
    puzzle_submission: bool = False

    @model_validator(mode="after")
    def _require_gym_or_puzzle(self) -> "RouteCreate":
        if self.puzzle_submission:
            if len(self.holds) < 3:
                raise ValueError("puzzle_submission requires at least 3 holds")
            return self
        if self.gym_id is None:
            raise ValueError("gym_id is required unless puzzle_submission=true")
        return self


class RouteUpdate(BaseModel):
    gym_id: Optional[UUID] = None
    title: Optional[str] = Field(default=None, max_length=128)
    description: Optional[str] = Field(default=None, max_length=4000)
    difficulty: Optional[Difficulty] = None
    setter_name: Optional[str] = Field(default=None, max_length=64)
    holds_color: Optional[HoldsColor] = None
    status: Optional[RouteStatus] = None
    image_url: Optional[str] = Field(default=None, min_length=1, max_length=512)
    image_thumb_url: Optional[str] = Field(default=None, max_length=512)
    is_beginner_friendly: Optional[bool] = None
    extra_image_urls: Optional[List[str]] = Field(default=None, max_length=8)


class RouteListItem(BaseModel):
    """Card-shape representation used by /api/routes list."""
    id: UUID
    gym: GymBrief
    title: Optional[str] = None
    difficulty: Difficulty
    setter_name: Optional[str] = None
    holds_color: Optional[HoldsColor] = None
    status: RouteStatus
    is_beginner_friendly: bool = False
    # 上传时由 vision_service 给出的「是否岩壁」CLIP 评分；纯审计字段，
    # 不参与可见性决策（不通过校验的图片在上传环节就会被 422 拦截，根本不会落盘）。
    image_review_score: Optional[float] = None
    image_review_model_version: Optional[str] = None
    image_url: str
    image_thumb_url: Optional[str] = None
    created_at: datetime
    created_by: UserBrief
    try_count: int
    comment_count: int
    completed_count: int = 0
    """当前登录用户是否已标记完成；未登录时恒为 null。"""
    my_completed: Optional[bool] = None
    """当前登录用户对该线路的尝试次数；未登录时恒为 null。"""
    my_try_count: Optional[int] = None
    # 已落库的岩点数量与「能不能脑攀」。放在列表项而不是只放详情：
    # 详情页会先用列表缓存渲染占位，缺了这两个字段脑攀入口会闪一下才出现。
    hold_count: int = 0
    has_brain_puzzle: bool = False

    model_config = ConfigDict(from_attributes=True)


class RouteDetail(RouteListItem):
    description: Optional[str] = None
    completed_count: int
    updated_at: datetime
    my_interaction: Optional[InteractionOut] = None
    viewer_is_gym_admin: bool = False
    is_beginner_friendly: bool = False
    extra_image_urls: List[str] = Field(default_factory=list)
    source_image_url: Optional[str] = None
    source_image_thumb_url: Optional[str] = None
    xp_award: Optional[XpAwardOut] = None


class RouteListResponse(BaseModel):
    items: List[RouteListItem]
    total: int
    page: int
    page_size: int
    fallback_items: List[RouteListItem] = Field(
        default_factory=list,
        description="筛选命中为 0 时：各色岩点随机各 1 条全站推荐（与 items 互斥展示）",
    )


class RouteSearchRequest(BaseModel):
    """POST /api/routes/search 的请求体。

    把筛选/搜索条件从 URL Query 改成 JSON Body，避免：
    1) 在浏览器历史 / 反向代理日志 / Referer 里泄漏用户搜索行为；
    2) URL 长度溢出（多选难度 + 中文搜索词）。
    Pydantic 仍然会做强类型校验，所有过滤条件最终都是 SQLAlchemy 绑定参数，
    与 GET 版本同样不存在 SQL 注入。
    """
    q: Optional[str] = Field(default=None, max_length=64)
    city: Optional[str] = Field(default=None, max_length=64)
    gym_id: Optional[UUID] = None
    created_by_me: bool = False
    my_manage_scope: bool = Field(
        default=False,
        description="true 时返回本人上传 + 担任岩馆管理员的馆内全部线路",
    )
    is_beginner_friendly: Optional[bool] = None
    difficulty: Optional[List[Difficulty]] = None
    holds_color: Optional[List[HoldsColor]] = Field(
        default=None,
        description="岩点颜色多选筛选",
    )
    status: Optional[str] = Field(default=None, pattern="^(all|active|retired)$")
    completion: Optional[str] = Field(
        default=None,
        pattern="^(completed|not_completed)$",
        description="登录用户按本人完成状态筛选：completed | not_completed",
    )
    liked: Optional[bool] = Field(
        default=None,
        description="true 时仅返回当前登录用户已尝试过的线路（兼容旧参数名）",
    )
    tried: Optional[bool] = Field(
        default=None,
        description="true 时仅返回当前登录用户已尝试过的线路",
    )
    sort: str = Field(default="latest", pattern="^(latest|heat|nearest)$")
    user_latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    user_longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    user_coord_type: str = Field(
        default="wgs84",
        description="user_latitude/longitude 坐标系：wgs84 | bd09ll",
    )
    user_coord_type: str = Field(
        default="wgs84",
        description="用户坐标系：wgs84=浏览器定位；bd09ll=与站内岩馆一致的百度坐标",
    )
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=9, ge=1, le=60)
    guest_color_showcase: bool = Field(
        default=False,
        description="筛选结果为空时的兜底：每种岩点颜色随机各 1 条 active 线路；每次请求重新随机",
    )


class BatchRouteStatusUpdateRequest(BaseModel):
    gym_id: UUID
    target_status: RouteStatus
    from_status: Optional[RouteStatus] = None
    uploaded_before: Optional[datetime] = None


class BatchRouteStatusUpdateResponse(BaseModel):
    updated_count: int
    gym_id: UUID
    target_status: RouteStatus
    from_status: Optional[RouteStatus] = None
    uploaded_before: Optional[datetime] = None
