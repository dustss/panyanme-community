"""全站公开留言墙。"""
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional
from app.models import User
from app.ratelimit import limiter, user_or_ip
from app.schemas.guestbook import (
    GuestbookCreate,
    GuestbookLikeOut,
    GuestbookLikeUpsert,
    GuestbookListResponse,
    GuestbookMessageOut,
)
from app.services import guestbook as guestbook_svc

router = APIRouter()


@router.get("/guestbook", response_model=GuestbookListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_messages(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    return guestbook_svc.list_guestbook(
        db, page=page, page_size=page_size, viewer=viewer
    )


@router.post("/guestbook", response_model=GuestbookMessageOut, status_code=201)
@limiter.limit(lambda: settings.ratelimit_guestbook, key_func=user_or_ip)
def create_message(
    request: Request,
    payload: GuestbookCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return guestbook_svc.create_guestbook_message(db, user=user, body=payload.body)


@router.delete("/guestbook/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_guestbook, key_func=user_or_ip)
def delete_message(
    request: Request,
    message_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    guestbook_svc.delete_guestbook_message(db, user=user, message_id=message_id)


@router.put("/guestbook/{message_id}/like", response_model=GuestbookLikeOut)
@limiter.limit(lambda: settings.ratelimit_guestbook_like, key_func=user_or_ip)
def upsert_like(
    request: Request,
    message_id: UUID,
    payload: GuestbookLikeUpsert,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return guestbook_svc.set_guestbook_like(
        db, user=user, message_id=message_id, liked=payload.liked
    )
