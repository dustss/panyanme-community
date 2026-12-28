"""登录用户提交问题反馈。"""
from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import FeedbackStatus, SiteFeedback, User
from app.ratelimit import limiter, user_or_ip
from app.schemas.feedback import FeedbackOut, FeedbackSubmit

router = APIRouter()


@router.post("/feedback", response_model=FeedbackOut, status_code=201)
@limiter.limit(lambda: settings.ratelimit_feedback, key_func=user_or_ip)
def submit_feedback(
    request: Request,
    payload: FeedbackSubmit,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = SiteFeedback(
        user_id=user.id,
        category=(payload.category or "").strip() or None,
        subject=payload.subject.strip(),
        body=payload.body.strip(),
        status=FeedbackStatus.open,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return FeedbackOut(
        id=row.id,
        status=row.status,
        category=row.category,
        subject=row.subject,
        created_at=row.created_at,
    )
