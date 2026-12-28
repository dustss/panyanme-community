"""Beta 广场 API。"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user_optional
from app.models import User
from app.ratelimit import limiter, user_or_ip
from app.schemas.beta_media import BetaMediaOut
from app.schemas.beta_square import BetaSquareFeedResponse, BetaSquareItemOut
from app.schemas.common import UserBrief
from app.services import beta_square_service as beta_square_svc

router = APIRouter()


@router.get("/beta-square/feed", response_model=BetaSquareFeedResponse)
@limiter.limit(lambda: settings.ratelimit_beta_square, key_func=user_or_ip)
def get_beta_square_feed(
    request: Request,
    limit: int = Query(5, ge=1, le=20),
    exclude_keys: Optional[str] = Query(
        None,
        description="逗号分隔的 route_id:author_id，用于客户端去重",
    ),
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    exclude = beta_square_svc.parse_exclude_keys(exclude_keys)
    raw_items = beta_square_svc.fetch_beta_square_feed(
        db,
        viewer_id=viewer.id if viewer else None,
        limit=limit,
        exclude_keys=exclude,
    )
    items = [
        BetaSquareItemOut(
            route_id=item["route_id"],
            beta_author=UserBrief.model_validate(item["beta_author"]),
            comment=item["comment"],
            updated_at=item["updated_at"],
            video=BetaMediaOut(**item["video"]),
            route_title=item["route_title"],
            route_difficulty=item["route_difficulty"],
            gym_name=item["gym_name"],
            gym_city=item["gym_city"],
            like_count=item["like_count"],
            dislike_count=item["dislike_count"],
            viewer_vote=item.get("viewer_vote"),
            viewer_is_following=item.get("viewer_is_following"),
        )
        for item in raw_items
    ]
    return BetaSquareFeedResponse(items=items)
