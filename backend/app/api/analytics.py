"""轻量埋点：题库 vs 线路库回访对比（AB / 转型判据）。"""
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user_optional
from app.models import User
from app.ratelimit import limiter, user_or_ip
from app.services.activity import record_activity

router = APIRouter(prefix="/analytics", tags=["analytics"])


class AnalyticsEventIn(BaseModel):
    kind: str = Field(min_length=1, max_length=32)
    path: Optional[str] = Field(default=None, max_length=256)
    day: Optional[str] = Field(default=None, max_length=16)
    meta: dict[str, Any] = Field(default_factory=dict)


@router.post("/events", status_code=204)
@limiter.limit("60/minute", key_func=user_or_ip)
def post_event(
    request: Request,
    payload: AnalyticsEventIn,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    """匿名只限流；登录用户写入活动流（kind 为自由字符串，不进粉丝 feed）。"""
    if viewer is None:
        return None
    allowed = {"brain_page_view", "browse_page_view", "brain_solve", "brain_timed_start"}
    if payload.kind not in allowed:
        return None
    day = payload.day or datetime.now(timezone.utc).date().isoformat()
    # 每天每种 kind 只记一次，便于估「日活触达」而非点击风暴
    record_activity(
        db,
        user_id=viewer.id,
        kind=payload.kind,
        dedupe_key=f"analytics:{payload.kind}:{day}",
        payload={
            "path": payload.path,
            "day": day,
            **(payload.meta or {}),
        },
        notify_followers=False,
    )
    db.commit()
    return None
