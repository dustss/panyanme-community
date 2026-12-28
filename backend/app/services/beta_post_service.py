"""线路 Beta 帖：一人可发多条文字 / 视频 / 挑战摘要。"""
from __future__ import annotations

from typing import Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import case, delete, func, select
from sqlalchemy.orm import Session, joinedload

from app.models import Route, RouteBetaPost
from app.models.beta_media import BetaMediaAsset, BetaMediaKind, BetaMediaStatus
from app.models.beta_post_vote import BetaPostVote
from app.models.beta_share_vote import BetaVoteValue
from app.models.route_beta_post import BetaPostSource

ViewerVote = Optional[str]  # "like" | "dislike"


def create_beta_post(
    db: Session,
    *,
    route_id: UUID,
    user_id: UUID,
    source: str,
    body_text: Optional[str] = None,
    media_asset_ids: Optional[list[UUID]] = None,
) -> RouteBetaPost:
    route = db.get(Route, route_id)
    if route is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")

    text = (body_text or "").strip() or None
    media_ids = list(media_asset_ids or [])
    if not text and not media_ids:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Beta 需要文字或媒体")

    if source not in {s.value for s in BetaPostSource}:
        source = BetaPostSource.text.value
    if media_ids and source == BetaPostSource.text.value:
        source = BetaPostSource.video.value

    post = RouteBetaPost(
        route_id=route_id,
        user_id=user_id,
        source=source,
        body_text=text,
    )
    db.add(post)
    db.flush()

    if media_ids:
        _attach_media_to_post(
            db, post_id=post.id, user_id=user_id, route_id=route_id, media_asset_ids=media_ids
        )
    db.commit()
    db.refresh(post)
    return post


def _attach_media_to_post(
    db: Session,
    *,
    post_id: UUID,
    user_id: UUID,
    route_id: UUID,
    media_asset_ids: list[UUID],
) -> None:
    assets = db.execute(
        select(BetaMediaAsset).where(BetaMediaAsset.id.in_(media_asset_ids))
    ).scalars().all()
    found = {a.id: a for a in assets}
    missing = [mid for mid in media_asset_ids if mid not in found]
    if missing:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown media asset id")

    ordered = [found[mid] for mid in media_asset_ids]
    kinds = {a.kind for a in ordered}
    if len(kinds) != 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Cannot mix images and video")
    kind = kinds.pop()
    for a in ordered:
        if a.user_id != user_id or a.route_id != route_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Media asset scope mismatch")
        if a.beta_post_id is not None and a.beta_post_id != post_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Media already attached")
        if a.status not in (BetaMediaStatus.ready, BetaMediaStatus.pending):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Media asset is not usable")
        if kind == BetaMediaKind.video and a.status == BetaMediaStatus.failed:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Media asset failed")

    if kind == BetaMediaKind.video and len(ordered) != 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Exactly one video allowed")

    for i, a in enumerate(ordered):
        a.beta_post_id = post_id
        a.sort_order = i


def list_beta_posts(
    db: Session,
    *,
    route_id: UUID,
    page: int = 1,
    page_size: int = 20,
    viewer_id: Optional[UUID] = None,
) -> tuple[list[dict], int]:
    total = int(
        db.execute(
            select(func.count())
            .select_from(RouteBetaPost)
            .where(RouteBetaPost.route_id == route_id)
        ).scalar_one()
    )
    if total == 0:
        return [], 0

    rows = (
        db.execute(
            select(RouteBetaPost)
            .where(RouteBetaPost.route_id == route_id)
            .options(joinedload(RouteBetaPost.user))
            .order_by(RouteBetaPost.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .unique()
        .all()
    )
    post_ids = [p.id for p in rows]
    media_map = _media_by_post(db, post_ids)
    vote_map = _vote_counts(db, post_ids)
    viewer_votes: dict[UUID, str] = {}
    if viewer_id and post_ids:
        viewer_votes = _viewer_votes(db, post_ids, viewer_id)

    items = []
    for p in rows:
        likes, dislikes = vote_map.get(p.id, (0, 0))
        items.append(
            {
                "id": p.id,
                "source": p.source,
                "body_text": p.body_text or "",
                "created_at": p.created_at,
                "updated_at": p.updated_at,
                "user": {
                    "id": p.user.id,
                    "username": p.user.username,
                    "nickname": p.user.nickname,
                    "avatar_url": p.user.avatar_url,
                    "level": p.user.level,
                    "equipped_avatar_frame_key": p.user.equipped_avatar_frame_key,
                    "equipped_title_prefix_key": p.user.equipped_title_prefix_key,
                },
                "media": media_map.get(p.id, []),
                "like_count": likes,
                "dislike_count": dislikes,
                "viewer_vote": viewer_votes.get(p.id),
            }
        )
    return items, total


def _media_by_post(db: Session, post_ids: list[UUID]) -> dict[UUID, list]:
    if not post_ids:
        return {}
    assets = (
        db.execute(
            select(BetaMediaAsset)
            .where(
                BetaMediaAsset.beta_post_id.in_(post_ids),
                BetaMediaAsset.status == BetaMediaStatus.ready,
            )
            .order_by(BetaMediaAsset.sort_order)
        )
        .scalars()
        .all()
    )
    out: dict[UUID, list] = {}
    for a in assets:
        kind = a.kind.value if hasattr(a.kind, "value") else str(a.kind)
        out.setdefault(a.beta_post_id, []).append(
            {
                "id": a.id,
                "kind": kind,
                "public_url": a.public_url or "",
                "thumb_url": a.thumb_url,
                "mime_type": a.mime_type,
                "byte_size": a.byte_size,
                "duration_ms": a.duration_ms,
                "sort_order": a.sort_order,
            }
        )
    return out


def _vote_counts(db: Session, post_ids: list[UUID]) -> dict[UUID, tuple[int, int]]:
    if not post_ids:
        return {}
    rows = db.execute(
        select(
            BetaPostVote.beta_post_id,
            func.coalesce(
                func.sum(case((BetaPostVote.vote == BetaVoteValue.like.value, 1), else_=0)),
                0,
            ),
            func.coalesce(
                func.sum(
                    case((BetaPostVote.vote == BetaVoteValue.dislike.value, 1), else_=0)
                ),
                0,
            ),
        )
        .where(BetaPostVote.beta_post_id.in_(post_ids))
        .group_by(BetaPostVote.beta_post_id)
    ).all()
    return {row[0]: (int(row[1]), int(row[2])) for row in rows}


def _viewer_votes(
    db: Session, post_ids: list[UUID], voter_id: UUID
) -> dict[UUID, str]:
    rows = db.execute(
        select(BetaPostVote.beta_post_id, BetaPostVote.vote).where(
            BetaPostVote.beta_post_id.in_(post_ids),
            BetaPostVote.voter_user_id == voter_id,
        )
    ).all()
    out: dict[UUID, str] = {}
    for pid, vote in rows:
        out[pid] = "like" if vote == BetaVoteValue.like.value else "dislike"
    return out


def upsert_post_vote(
    db: Session,
    *,
    post_id: UUID,
    voter_user_id: UUID,
    vote: Optional[str],
) -> tuple[int, int, ViewerVote]:
    post = db.get(RouteBetaPost, post_id)
    if post is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Beta not found")
    if post.user_id == voter_user_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "不能给自己的 Beta 投票")

    row = db.get(BetaPostVote, (post_id, voter_user_id))
    if vote is None:
        if row is not None:
            db.delete(row)
            db.commit()
    else:
        if vote not in ("like", "dislike"):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid vote")
        value = BetaVoteValue.like.value if vote == "like" else BetaVoteValue.dislike.value
        if row is None:
            db.add(
                BetaPostVote(
                    beta_post_id=post_id,
                    voter_user_id=voter_user_id,
                    vote=value,
                )
            )
        else:
            row.vote = value
        db.commit()

    counts = _vote_counts(db, [post_id]).get(post_id, (0, 0))
    viewer = _viewer_votes(db, [post_id], voter_user_id).get(post_id)
    return counts[0], counts[1], viewer


def count_posts_for_route(db: Session, route_id: UUID) -> int:
    return int(
        db.execute(
            select(func.count())
            .select_from(RouteBetaPost)
            .where(RouteBetaPost.route_id == route_id)
        ).scalar_one()
    )


def post_counts_for_routes(db: Session, route_ids: list[UUID]) -> dict[UUID, int]:
    if not route_ids:
        return {}
    rows = db.execute(
        select(RouteBetaPost.route_id, func.count())
        .where(RouteBetaPost.route_id.in_(route_ids))
        .group_by(RouteBetaPost.route_id)
    ).all()
    return {rid: int(n) for rid, n in rows}
