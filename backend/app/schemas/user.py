"""User-facing DTOs."""
from __future__ import annotations

from datetime import date, datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models import UserRole

from app.schemas.common import GymBrief, UserBrief
from app.schemas.xp import XpAwardOut


_FORBIDDEN_NICKNAME_CHARS = {"\x00", "\r", "\t"}


def _strip_control_chars(value: str) -> str:
    """剔除控制字符 / NUL，仅允许换行（bio 多行可读）。"""
    cleaned = "".join(c for c in value if c == "\n" or ord(c) >= 0x20)
    return cleaned


class UserOut(UserBrief):
    role: UserRole
    has_password: bool = False
    bio: Optional[str] = None
    xp_total: int = 0
    unlocked_cosmetic_keys: List[str] = Field(default_factory=list)
    xp_in_current_level: int = 0
    xp_needed_to_next_level: Optional[int] = None
    onboarding_step: int = 0
    onboarding_completed: bool = False
    check_in_streak_days: int = 0
    xp_award: Optional[XpAwardOut] = Field(
        default=None,
        description="仅资料/头像变更等写操作可能附带，GET /me 恒为 null",
    )

    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="after")
    def _fill_xp_progress(self) -> "UserOut":
        from app.xp_config import xp_progress_segment

        lv, seg, need = xp_progress_segment(self.xp_total)
        self.xp_in_current_level = seg
        self.xp_needed_to_next_level = need
        self.level = lv
        return self


class UserActivityDayOut(BaseModel):
    date: date
    count: int = Field(default=0, ge=0)


class UserCompletionActivityOut(BaseModel):
    from_date: date
    to_date: date
    days: List[UserActivityDayOut] = Field(default_factory=list)
    total_completions: int = Field(default=0, ge=0)
    total_tries: int = Field(default=0, ge=0)


class UserProfile(BaseModel):
    """`/api/users/{username}` 公开主页字段。

    - 任何访问者都可以查看，不返回 email / 密码 / 角色等敏感信息；
    - 评论区点击头像/昵称即跳转此处，默认看到 bio 与互动列表。
    - `routes_completed_count` / `routes_tried_count`：该用户互动记录中标记完成 / 尝试过的线路条数；
    - `routes_uploaded_count` / `beta_shares_count`：社区贡献（上传线路、Beta 分享）。
    """
    id: UUID
    username: str
    nickname: str
    avatar_url: Optional[str] = None
    bio: Optional[str] = None
    created_at: datetime
    routes_completed_count: int = Field(default=0, ge=0)
    routes_tried_count: int = Field(default=0, ge=0)
    upload_likes_received_count: int = Field(
        default=0,
        ge=0,
        description="已废弃展示，保留兼容；现为收到的尝试总次数",
    )
    routes_uploaded_count: int = Field(default=0, ge=0)
    beta_shares_count: int = Field(default=0, ge=0)
    completion_activity: UserCompletionActivityOut
    administered_gyms: List[GymBrief] = Field(
        default_factory=list,
        description="该用户担任岩馆管理员的岩馆（公开信息）",
    )
    level: int = 1
    xp_total: int = 0
    xp_in_current_level: int = 0
    xp_needed_to_next_level: Optional[int] = None
    unlocked_cosmetic_keys: List[str] = Field(default_factory=list)
    equipped_avatar_frame_key: Optional[str] = None
    equipped_title_prefix_key: Optional[str] = None
    total_check_ins: int = Field(default=0, ge=0)
    unique_gyms_visited: int = Field(default=0, ge=0)
    follower_count: int = Field(default=0, ge=0)
    following_count: int = Field(default=0, ge=0)
    viewer_is_following: Optional[bool] = Field(
        default=None,
        description="当前登录用户是否已关注该用户；未登录为 null",
    )

    model_config = ConfigDict(from_attributes=True)


class UpdateMeRequest(BaseModel):
    """`PATCH /api/auth/me` 修改昵称 / 个人简介。"""
    nickname: Optional[str] = Field(default=None, min_length=1, max_length=32)
    bio: Optional[str] = Field(default=None, max_length=140)
    equipped_avatar_frame_key: Optional[str] = Field(
        default=None, max_length=64, description="null 表示卸下相框"
    )
    equipped_title_prefix_key: Optional[str] = Field(
        default=None, max_length=64, description="null 表示卸下前缀"
    )

    @field_validator("nickname")
    @classmethod
    def _nickname_clean(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        v = v.strip()
        if not v:
            raise ValueError("昵称不能为空")
        v = _strip_control_chars(v)
        if any(c in v for c in _FORBIDDEN_NICKNAME_CHARS):
            raise ValueError("昵称含有不允许的控制字符")
        if "\n" in v:
            raise ValueError("昵称不能包含换行")
        return v

    @field_validator("bio")
    @classmethod
    def _bio_clean(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        v = _strip_control_chars(v).strip()
        # 空字符串视为清空 bio
        return v or None
