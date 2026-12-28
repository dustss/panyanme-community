"""RouteUserInteraction DTOs."""
from datetime import datetime
from typing import List, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import Difficulty, HoldsColor, RouteStatus
from app.schemas.beta_media import BetaMediaOut
from app.schemas.common import GymBrief
from app.schemas.common import UserBrief
from app.schemas.xp import XpAwardOut


class InteractionUpsert(BaseModel):
    """Partial update — only fields included in the body get changed.

    Use empty string for `comment` to clear it (server treats '' as null).
    """
    completed: Optional[bool] = None
    comment: Optional[str] = Field(default=None, max_length=2000)
    media_asset_ids: Optional[List[UUID]] = None

    @field_validator("comment")
    @classmethod
    def _strip_control_chars(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        # 允许换行 \n，但禁止其他控制字符 / NUL，避免污染存储与日志
        cleaned = "".join(
            c for c in v if c == "\n" or c == "\t" or ord(c) >= 0x20
        )
        cleaned = cleaned.strip()
        return cleaned or None


class InteractionOut(BaseModel):
    completed: bool
    try_count: int = Field(default=0, ge=0)
    comment: Optional[str] = None
    updated_at: datetime
    xp_award: Optional[XpAwardOut] = None
    media: List[BetaMediaOut] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


class TryOut(BaseModel):
    """POST /routes/{id}/try 响应：本人互动 + 线路全站尝试次数。"""

    completed: bool
    try_count: int = Field(ge=0, description="当前用户对该线路的尝试次数")
    comment: Optional[str] = None
    updated_at: datetime
    route_try_count: int = Field(ge=0, description="该线路全站尝试总次数")
    my_try_count: int = Field(ge=0, description="同 try_count，便于列表乐观更新")
    xp_award: Optional[XpAwardOut] = None
    media: List[BetaMediaOut] = Field(default_factory=list)


class CommentOut(BaseModel):
    user: UserBrief
    completed: bool
    comment: str
    updated_at: datetime
    media: List[BetaMediaOut] = Field(default_factory=list)
    like_count: int = Field(default=0, ge=0)
    dislike_count: int = Field(default=0, ge=0)
    viewer_vote: Optional[Literal["like", "dislike"]] = None

    model_config = ConfigDict(from_attributes=True)


class BetaVoteUpsert(BaseModel):
    """`vote=null` 表示取消投票；`like` / `dislike` 互斥，再次点击同项可取消。"""

    vote: Optional[Literal["like", "dislike"]] = None


class BetaVoteOut(BaseModel):
    like_count: int = Field(ge=0)
    dislike_count: int = Field(ge=0)
    viewer_vote: Optional[Literal["like", "dislike"]] = None


class CommentListResponse(BaseModel):
    items: List[CommentOut]
    total: int
    page: int
    page_size: int


class BetaPostCreate(BaseModel):
    """新建一条 Beta 帖（文字和/或媒体）；每次调用新增，不覆盖旧帖。"""

    body_text: Optional[str] = Field(default=None, max_length=2000)
    media_asset_ids: Optional[List[UUID]] = None
    source: Optional[Literal["text", "video", "challenge"]] = None

    @field_validator("body_text")
    @classmethod
    def _strip_control_chars(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        cleaned = "".join(c for c in v if c == "\n" or c == "\t" or ord(c) >= 0x20)
        cleaned = cleaned.strip()
        return cleaned or None


class BetaPostOut(BaseModel):
    id: UUID
    source: str
    body_text: str = ""
    created_at: datetime
    updated_at: datetime
    user: UserBrief
    media: List[BetaMediaOut] = Field(default_factory=list)
    like_count: int = Field(default=0, ge=0)
    dislike_count: int = Field(default=0, ge=0)
    viewer_vote: Optional[Literal["like", "dislike"]] = None


class BetaPostListResponse(BaseModel):
    items: List[BetaPostOut]
    total: int
    page: int
    page_size: int


class RouteMini(BaseModel):
    id: str
    gym: GymBrief
    title: Optional[str] = None
    difficulty: Difficulty
    setter_name: Optional[str] = None
    holds_color: Optional[HoldsColor] = None
    status: RouteStatus
    image_url: str
    image_thumb_url: Optional[str] = None
    created_at: datetime


class MyInteractionItem(BaseModel):
    route: RouteMini
    interaction: InteractionOut


class MyInteractionListResponse(BaseModel):
    items: List[MyInteractionItem]
    total: int
    page: int
    page_size: int


class GymCheckInFeedItem(BaseModel):
    gym: GymBrief
    checked_in_at: datetime


class MyFeedItem(BaseModel):
    """「我的」页活动流：上传线路 + 线路互动 + 岩馆打卡。"""

    kind: Literal["route_interaction", "gym_check_in", "route_created"]
    occurred_at: datetime
    route_interaction: Optional[MyInteractionItem] = None
    gym_check_in: Optional[GymCheckInFeedItem] = None
    route_created: Optional[RouteMini] = None


class MyFeedListResponse(BaseModel):
    items: List[MyFeedItem]
    total: int
    page: int
    page_size: int


class AdminCommentItem(BaseModel):
    route: RouteMini
    user: UserBrief
    completed: bool
    comment: str
    updated_at: datetime


class AdminCommentListResponse(BaseModel):
    items: List[AdminCommentItem]
    total: int
    page: int
    page_size: int


class CommentModerateUpdate(BaseModel):
    """站点管理员或岩馆管理员修改他人 Beta 文本。"""

    comment: str = Field(max_length=2000)

    @field_validator("comment")
    @classmethod
    def _strip_control_chars(cls, v: str) -> str:
        cleaned = "".join(c for c in v if c == "\n" or c == "\t" or ord(c) >= 0x20)
        cleaned = cleaned.strip()
        if not cleaned:
            raise ValueError("comment cannot be empty after trim")
        return cleaned
