"""Beta 广场：近 7 日全站视频 Beta 加权随机 feed。"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

from sqlalchemy import and_, case, func, or_, select, tuple_
from sqlalchemy.orm import Session

from app.models import Gym, Route, RouteUserInteraction, User
from app.models.beta_media import BetaMediaAsset, BetaMediaKind, BetaMediaStatus
from app.models.beta_share_vote import BetaShareVote, BetaVoteValue
from app.models.route import RouteStatus
from app.services import beta_vote_service as beta_vote_svc
from app.services.follow import is_following

FEED_WINDOW_DAYS = 7
DEFAULT_LIMIT = 5
MAX_LIMIT = 20
MAX_EXCLUDE_KEYS = 100


def parse_exclude_keys(raw: str | None) -> list[tuple[UUID, UUID]]:
    """解析 `route_id:author_id` 逗号分隔列表。"""
    if not raw or not raw.strip():
        return []
    out: list[tuple[UUID, UUID]] = []
    for part in raw.split(",")[:MAX_EXCLUDE_KEYS]:
        piece = part.strip()
        if not piece or ":" not in piece:
            continue
        route_s, author_s = piece.split(":", 1)
        try:
            out.append((UUID(route_s.strip()), UUID(author_s.strip())))
        except ValueError:
            continue
    return out


def _vote_stats_subquery():
    like_count = func.coalesce(
        func.sum(case((BetaShareVote.vote == BetaVoteValue.like.value, 1), else_=0)),
        0,
    ).label("like_count")
    dislike_count = func.coalesce(
        func.sum(
            case((BetaShareVote.vote == BetaVoteValue.dislike.value, 1), else_=0)
        ),
        0,
    ).label("dislike_count")
    return (
        select(
            BetaShareVote.route_id.label("route_id"),
            BetaShareVote.beta_author_user_id.label("beta_author_user_id"),
            like_count,
            dislike_count,
        )
        .group_by(BetaShareVote.route_id, BetaShareVote.beta_author_user_id)
        .subquery("beta_square_vote_stats")
    )


def _primary_video_subquery():
    """每个 (route_id, user_id) 取 sort_order 最小的 ready 视频。"""
    min_sort = (
        select(
            BetaMediaAsset.route_id.label("route_id"),
            BetaMediaAsset.user_id.label("user_id"),
            func.min(BetaMediaAsset.sort_order).label("min_sort"),
        )
        .where(
            BetaMediaAsset.kind == BetaMediaKind.video.value,
            BetaMediaAsset.status == BetaMediaStatus.ready.value,
        )
        .group_by(BetaMediaAsset.route_id, BetaMediaAsset.user_id)
        .subquery("beta_square_min_video_sort")
    )
    return (
        select(BetaMediaAsset)
        .join(
            min_sort,
            and_(
                BetaMediaAsset.route_id == min_sort.c.route_id,
                BetaMediaAsset.user_id == min_sort.c.user_id,
                BetaMediaAsset.sort_order == min_sort.c.min_sort,
                BetaMediaAsset.kind == BetaMediaKind.video.value,
                BetaMediaAsset.status == BetaMediaStatus.ready.value,
            ),
        )
        .subquery("beta_square_primary_video")
    )


def _community_filter_exprs(vote_stats):
    like_count = func.coalesce(vote_stats.c.like_count, 0)
    dislike_count = func.coalesce(vote_stats.c.dislike_count, 0)
    net_score = like_count - dislike_count
    return and_(
        net_score >= -2,
        or_(dislike_count < 3, like_count >= dislike_count),
    )


def deduplicate_adjacent_authors(rows: list) -> list:
    """同一批结果内避免相邻 slide 为同一作者。"""
    if len(rows) < 2:
        return rows
    out = list(rows)
    for i in range(1, len(out)):
        if out[i].user_id == out[i - 1].user_id:
            swap_idx = next(
                (j for j in range(i + 1, len(out)) if out[j].user_id != out[i - 1].user_id),
                None,
            )
            if swap_idx is not None:
                out[i], out[swap_idx] = out[swap_idx], out[i]
    return out


def fetch_beta_square_feed(
    db: Session,
    *,
    viewer_id: Optional[UUID],
    limit: int = DEFAULT_LIMIT,
    exclude_keys: list[tuple[UUID, UUID]] | None = None,
) -> list[dict]:
    """返回 Beta 广场条目（dict 结构，供 API 层转 DTO）。"""
    limit = max(1, min(limit, MAX_LIMIT))
    exclude_keys = exclude_keys or []
    since = datetime.now(timezone.utc) - timedelta(days=FEED_WINDOW_DAYS)

    vote_stats = _vote_stats_subquery()
    primary_video = _primary_video_subquery()

    activity_at = func.greatest(
        RouteUserInteraction.updated_at,
        func.coalesce(primary_video.c.completed_at, primary_video.c.created_at),
    )

    like_count = func.coalesce(vote_stats.c.like_count, 0)
    dislike_count = func.coalesce(vote_stats.c.dislike_count, 0)
    net_likes = func.greatest(like_count - dislike_count, 0)
    total_votes = like_count + dislike_count

    age_hours = func.extract("epoch", func.now() - activity_at) / 3600.0
    rank_score = (
        0.45 * func.exp(-age_hours / 48.0)
        + 0.25 * func.ln(1 + net_likes)
        + 0.20
        * case((total_votes < 5, 1.0), else_=0.0)
        + 0.10 * func.random()
    )

    stmt = (
        select(
            primary_video.c.id.label("asset_id"),
            primary_video.c.route_id,
            primary_video.c.user_id,
            primary_video.c.public_url,
            primary_video.c.thumb_url,
            primary_video.c.mime_type,
            primary_video.c.byte_size,
            primary_video.c.duration_ms,
            primary_video.c.sort_order,
            RouteUserInteraction.comment,
            RouteUserInteraction.updated_at,
            Route.title,
            Route.difficulty,
            Gym.name.label("gym_name"),
            Gym.city.label("gym_city"),
            like_count.label("like_count"),
            dislike_count.label("dislike_count"),
            rank_score.label("rank_score"),
        )
        .select_from(primary_video)
        .join(
            RouteUserInteraction,
            and_(
                RouteUserInteraction.route_id == primary_video.c.route_id,
                RouteUserInteraction.user_id == primary_video.c.user_id,
            ),
        )
        .join(Route, Route.id == primary_video.c.route_id)
        .join(Gym, Gym.id == Route.gym_id)
        .outerjoin(
            vote_stats,
            and_(
                vote_stats.c.route_id == primary_video.c.route_id,
                vote_stats.c.beta_author_user_id == primary_video.c.user_id,
            ),
        )
        .where(
            Route.status == RouteStatus.active,
            activity_at >= since,
            _community_filter_exprs(vote_stats),
        )
        .order_by(rank_score.desc())
        .limit(limit)
    )

    if viewer_id is not None:
        stmt = stmt.where(primary_video.c.user_id != viewer_id)

    if exclude_keys:
        stmt = stmt.where(
            ~tuple_(primary_video.c.route_id, primary_video.c.user_id).in_(exclude_keys)
        )

    rows = db.execute(stmt).all()
    if not rows:
        return []

    # 加载作者 User 对象
    author_ids = list({row.user_id for row in rows})
    authors = {
        u.id: u
        for u in db.execute(select(User).where(User.id.in_(author_ids))).scalars().all()
    }

    ordered_rows = deduplicate_adjacent_authors(list(rows))

    route_author_pairs = [(r.route_id, r.user_id) for r in ordered_rows]
    viewer_votes: dict[UUID, str] = {}
    if viewer_id is not None:
        by_route: dict[UUID, list[UUID]] = {}
        for rid, uid in route_author_pairs:
            by_route.setdefault(rid, []).append(uid)
        for rid, uids in by_route.items():
            votes = beta_vote_svc.list_viewer_votes_for_route(
                db, route_id=rid, voter_user_id=viewer_id, author_user_ids=uids
            )
            viewer_votes.update(votes)

    following_map: dict[UUID, bool] = {}
    if viewer_id is not None:
        for uid in author_ids:
            if uid != viewer_id:
                following_map[uid] = is_following(db, viewer_id, uid)

    items: list[dict] = []
    for row in ordered_rows:
        author = authors.get(row.user_id)
        if author is None:
            continue
        difficulty = row.difficulty
        if hasattr(difficulty, "value"):
            difficulty = difficulty.value
        items.append(
            {
                "route_id": row.route_id,
                "beta_author": author,
                "comment": (row.comment or "").strip(),
                "updated_at": row.updated_at,
                "video": {
                    "id": row.asset_id,
                    "kind": "video",
                    "public_url": row.public_url or "",
                    "thumb_url": row.thumb_url,
                    "mime_type": row.mime_type,
                    "byte_size": row.byte_size,
                    "duration_ms": row.duration_ms,
                    "sort_order": row.sort_order,
                },
                "route_title": row.title or "",
                "route_difficulty": str(difficulty),
                "gym_name": row.gym_name,
                "gym_city": row.gym_city,
                "like_count": int(row.like_count or 0),
                "dislike_count": int(row.dislike_count or 0),
                "viewer_vote": viewer_votes.get(row.user_id),
                "viewer_is_following": following_map.get(row.user_id),
            }
        )
    return items
