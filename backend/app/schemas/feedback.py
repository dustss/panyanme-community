"""站内问题反馈 DTO。"""
from datetime import datetime
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.site_feedback import FeedbackStatus
from app.schemas.user import UserBrief


class FeedbackSubmit(BaseModel):
    """登录用户提交一条反馈。"""
    category: Optional[str] = Field(default=None, max_length=32)
    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=8000)


class FeedbackOut(BaseModel):
    id: UUID
    status: FeedbackStatus
    category: Optional[str]
    subject: str
    created_at: datetime


class AdminFeedbackItem(BaseModel):
    id: UUID
    status: FeedbackStatus
    category: Optional[str]
    subject: str
    body: str
    created_at: datetime
    updated_at: datetime
    created_by: UserBrief


class AdminFeedbackListResponse(BaseModel):
    items: list[AdminFeedbackItem]
    total: int
    page: int
    page_size: int


class AdminFeedbackStatusUpdate(BaseModel):
    status: Literal["open", "resolved"]
