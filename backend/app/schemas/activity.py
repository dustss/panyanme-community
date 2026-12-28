"""用户活动时间轴 DTO。"""
from __future__ import annotations

from datetime import datetime
from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, Field


class ActivityEventOut(BaseModel):
    id: str
    kind: str
    occurred_at: datetime
    payload: Optional[dict[str, Any]] = None

    model_config = ConfigDict(from_attributes=True)


class ActivityListResponse(BaseModel):
    items: List[ActivityEventOut]
    total: int
    page: int
    page_size: int
