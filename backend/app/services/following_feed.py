"""关注动态：岩友活动事件（不含岩馆线路更新）。"""
from __future__ import annotations

from datetime import timedelta
from uuid import UUID

from sqlalchemy import desc, func, literal, select
from sqlalchemy.orm import Session, joinedload
from sqlalchemy.sql import Select

from app.models import (
    Gym,
    Route,
    User,
    UserActivityEvent,
    UserFollow,
    UserGymFavorite,
)
from app.schemas.common import GymBrief, UserBrief
from app.schemas.following_feed import (
    FollowingFeedItemOut,
    FollowingFeedResponse,
    FollowingFeedSuggestionsOut,
)
from app.schemas.interaction import RouteMini


_SUGGEST_GYM_LIMIT = 6
_SUGGEST_ROUTE_LIMIT = 6


def _following_feed_source_query(
    *,
    following_ids: list[UUID],
) -> Select | None:
    if not following_ids:
        return None
    return select(
        literal("user").label("source"),
        UserActivityEvent.occurred_at.label("occurred_at"),
        UserActivityEvent.id.label("ref_id"),
    ).where(UserActivityEvent.user_id.in_(following_ids))


def _following_feed_page_query(combined, *, offset: int, page_size: int) -> Select:
    return (
        select(combined.c.source, combined.c.occurred_at, combined.c.ref_id)
        .order_by(
            desc(combined.c.occurred_at),
            combined.c.source.asc(),
            combined.c.ref_id.asc(),
        )
        .offset(offset)
        .limit(page_size)
    )


def _route_to_mini(route: Route) -> RouteMini:
    gym = route.gym
    return RouteMini(
        id=str(route.id),
        gym=GymBrief.model_validate(gym),
        title=route.title,
        difficulty=route.difficulty,
        setter_name=route.setter_name,
        holds_color=route.holds_color,
        status=route.status,
        image_url=route.image_url,
        image_thumb_url=route.image_thumb_url or route.image_url,
        created_at=route.created_at,
    )


def _user_brief(user: User) -> UserBrief:
    return UserBrief.model_validate(user)


def _user_event(row: UserActivityEvent, actor: User) -> FollowingFeedItemOut:
    return FollowingFeedItemOut(
        id=str(row.id),
        source="user",
        kind=row.kind,
        occurred_at=row.occurred_at,
        actor=_user_brief(actor),
        payload=row.payload,
    )


def _load_following_gyms(db: Session, user_id: UUID) -> list[GymBrief]:
    gyms = (
        db.execute(
            select(Gym)
            .join(UserGymFavorite, UserGymFavorite.gym_id == Gym.id)
            .where(UserGymFavorite.user_id == user_id)
            .order_by(desc(UserGymFavorite.created_at))
        )
        .scalars()
        .all()
    )
    return [GymBrief.model_validate(g) for g in gyms]


def _load_following_users(db: Session, user_id: UUID) -> list[UserBrief]:
    users = (
        db.execute(
            select(User)
            .join(UserFollow, UserFollow.following_id == User.id)
            .where(UserFollow.follower_id == user_id)
            .order_by(desc(UserFollow.created_at))
        )
        .scalars()
        .all()
    )
    return [_user_brief(u) for u in users]


def _suggestions(db: Session) -> FollowingFeedSuggestionsOut:
    gyms = (
        db.execute(select(Gym).order_by(desc(Gym.created_at)).limit(_SUGGEST_GYM_LIMIT))
        .scalars()
        .all()
    )
    routes = (
        db.execute(
            select(Route)
            .options(joinedload(Route.gym))
            .order_by(desc(Route.created_at))
            .limit(_SUGGEST_ROUTE_LIMIT)
        )
        .scalars()
        .all()
    )
    return FollowingFeedSuggestionsOut(
        recent_gyms=[GymBrief.model_validate(g) for g in gyms],
        recent_routes=[_route_to_mini(r) for r in routes],
    )


def build_following_feed(
    db: Session,
    *,
    user_id: UUID,
    page: int,
    page_size: int,
) -> FollowingFeedResponse:
    following_ids = list(
        db.execute(
            select(UserFollow.following_id).where(UserFollow.follower_id == user_id)
        ).scalars()
    )
    gym_ids = list(
        db.execute(
            select(UserGymFavorite.gym_id).where(UserGymFavorite.user_id == user_id)
        ).scalars()
    )

    source_query = _following_feed_source_query(following_ids=following_ids)
    combined = source_query.subquery("following_feed") if source_query is not None else None

    total = (
        int(db.execute(select(func.count()).select_from(combined)).scalar_one() or 0)
        if combined is not None
        else 0
    )
    offset = (page - 1) * page_size

    page_rows = []
    if combined is not None:
        page_rows = db.execute(
            _following_feed_page_query(
                combined,
                offset=offset,
                page_size=page_size,
            )
        ).all()

    user_event_ids = [r.ref_id for r in page_rows if r.source == "user"]

    user_events_by_id: dict[UUID, tuple[UserActivityEvent, User]] = {}
    if user_event_ids:
        user_rows = (
            db.execute(
                select(UserActivityEvent, User)
                .join(User, User.id == UserActivityEvent.user_id)
                .where(UserActivityEvent.id.in_(user_event_ids))
            )
            .all()
        )
        user_events_by_id = {ev.id: (ev, actor) for ev, actor in user_rows}

    page_items: list[FollowingFeedItemOut] = []
    for row in page_rows:
        user_event = user_events_by_id.get(row.ref_id)
        if user_event is None:
            continue
        ev, actor = user_event
        page_items.append(_user_event(ev, actor))

    suggestions = _suggestions(db) if total == 0 else None
    following_gyms = _load_following_gyms(db, user_id)
    following_users = _load_following_users(db, user_id)

    return FollowingFeedResponse(
        items=page_items,
        total=total,
        page=page,
        page_size=page_size,
        following_user_count=len(following_ids),
        following_gym_count=len(gym_ids),
        following_gyms=following_gyms,
        following_users=following_users,
        suggestions=suggestions,
    )
