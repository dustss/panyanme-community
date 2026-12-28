"""全站留言墙查询、关注状态与点赞。"""
from __future__ import annotations

from typing import Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.models import GuestbookLike, GuestbookMessage, User, UserRole
from app.schemas.common import UserBrief
from app.schemas.guestbook import GuestbookLikeOut, GuestbookListResponse, GuestbookMessageOut
from app.services.follow import following_id_set


def like_counts(db: Session, message_ids: list[UUID]) -> dict[UUID, int]:
    if not message_ids:
        return {}
    rows = db.execute(
        select(GuestbookLike.message_id, func.count())
        .where(GuestbookLike.message_id.in_(message_ids))
        .group_by(GuestbookLike.message_id)
    ).all()
    return {row[0]: int(row[1]) for row in rows}


def viewer_liked_ids(db: Session, message_ids: list[UUID], user_id: UUID) -> set[UUID]:
    if not message_ids:
        return set()
    rows = db.execute(
        select(GuestbookLike.message_id).where(
            GuestbookLike.message_id.in_(message_ids),
            GuestbookLike.user_id == user_id,
        )
    ).scalars().all()
    return set(rows)


def _to_out(
    row: GuestbookMessage,
    *,
    viewer: Optional[User],
    following_ids: set[UUID],
    like_count: int,
    viewer_has_liked: Optional[bool],
) -> Optional[GuestbookMessageOut]:
    if row.user is None:
        return None
    is_self = viewer is not None and viewer.id == row.user_id
    can_delete = viewer is not None and (
        is_self or viewer.role == UserRole.admin
    )
    following: Optional[bool] = None
    if viewer is not None and not is_self:
        following = row.user_id in following_ids
    return GuestbookMessageOut(
        id=row.id,
        body=row.body,
        created_at=row.created_at,
        author=UserBrief.model_validate(row.user),
        viewer_is_following=following,
        viewer_can_delete=can_delete,
        like_count=like_count,
        viewer_has_liked=viewer_has_liked,
    )


def list_guestbook(
    db: Session,
    *,
    page: int,
    page_size: int,
    viewer: Optional[User],
) -> GuestbookListResponse:
    total = int(
        db.execute(select(func.count()).select_from(GuestbookMessage)).scalar_one() or 0
    )
    rows = (
        db.execute(
            select(GuestbookMessage)
            .options(joinedload(GuestbookMessage.user))
            .order_by(GuestbookMessage.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    ids = [r.id for r in rows]
    counts = like_counts(db, ids)
    liked: set[UUID] = set()
    following_ids: set[UUID] = set()
    if viewer is not None:
        liked = viewer_liked_ids(db, ids, viewer.id)
        following_ids = following_id_set(db, viewer.id, [r.user_id for r in rows])
    items: list[GuestbookMessageOut] = []
    for row in rows:
        item = _to_out(
            row,
            viewer=viewer,
            following_ids=following_ids,
            like_count=counts.get(row.id, 0),
            viewer_has_liked=(row.id in liked) if viewer is not None else None,
        )
        if item is not None:
            items.append(item)
    return GuestbookListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


def create_guestbook_message(db: Session, *, user: User, body: str) -> GuestbookMessageOut:
    row = GuestbookMessage(user_id=user.id, body=body)
    db.add(row)
    db.commit()
    db.refresh(row)
    row.user = user
    out = _to_out(
        row,
        viewer=user,
        following_ids=set(),
        like_count=0,
        viewer_has_liked=False,
    )
    assert out is not None
    return out


def delete_guestbook_message(db: Session, *, user: User, message_id: UUID) -> None:
    row = db.get(GuestbookMessage, message_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "留言不存在")
    if row.user_id != user.id and user.role != UserRole.admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "只能删除自己的留言")
    db.delete(row)
    db.commit()


def set_guestbook_like(
    db: Session, *, user: User, message_id: UUID, liked: bool
) -> GuestbookLikeOut:
    row = db.get(GuestbookMessage, message_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "留言不存在")
    existing = db.get(GuestbookLike, (message_id, user.id))
    if liked and existing is None:
        db.add(GuestbookLike(message_id=message_id, user_id=user.id))
        db.commit()
    elif not liked and existing is not None:
        db.delete(existing)
        db.commit()
    count = like_counts(db, [message_id]).get(message_id, 0)
    return GuestbookLikeOut(like_count=count, viewer_has_liked=liked)
