"""当前用户活动流：上传线路 + 线路互动 + 岩馆打卡（按时间倒序）。"""
from __future__ import annotations

from uuid import UUID

from sqlalchemy import and_, desc, exists, func, literal, or_, select, union_all
from sqlalchemy.orm import Session, joinedload

from app.models import BetaMediaAsset, GymCheckIn, Route, RouteUserInteraction
from app.models.beta_media import BetaMediaStatus
from app.schemas.beta_media import BetaMediaOut
from app.schemas.common import GymBrief
from app.schemas.interaction import (
    GymCheckInFeedItem,
    InteractionOut,
    MyFeedItem,
    MyFeedListResponse,
    MyInteractionItem,
)
from app.services import beta_media_service as beta_media_svc


def _media_out_list(assets) -> list[BetaMediaOut]:
    return [BetaMediaOut.model_validate(a) for a in assets]


def _interaction_item(db: Session, rui: RouteUserInteraction, *, to_route_mini) -> MyInteractionItem:
    media = beta_media_svc.list_ready_media(
        db, user_id=rui.user_id, route_id=rui.route_id
    )
    base = InteractionOut.model_validate(rui)
    interaction = base.model_copy(update={"media": _media_out_list(media)})
    return MyInteractionItem(
        route=to_route_mini(rui.route),
        interaction=interaction,
    )


def list_user_feed(
    db: Session,
    user_id: UUID,
    page: int,
    page_size: int,
    *,
    to_route_mini,
) -> MyFeedListResponse:
    media_exists = (
        select(BetaMediaAsset.id)
        .where(
            BetaMediaAsset.user_id == RouteUserInteraction.user_id,
            BetaMediaAsset.route_id == RouteUserInteraction.route_id,
            BetaMediaAsset.status == BetaMediaStatus.ready,
        )
        .correlate(RouteUserInteraction)
        .exists()
    )

    interaction_rows = select(
        literal("route_interaction").label("feed_kind"),
        RouteUserInteraction.updated_at.label("sort_at"),
        RouteUserInteraction.route_id.label("ref_id"),
    ).where(
        RouteUserInteraction.user_id == user_id,
        or_(
            RouteUserInteraction.completed.is_(True),
            RouteUserInteraction.try_count > 0,
            and_(
                RouteUserInteraction.comment.isnot(None),
                func.length(func.trim(RouteUserInteraction.comment)) > 0,
            ),
            media_exists,
        ),
    )

    checkin_rows = select(
        literal("gym_check_in").label("feed_kind"),
        GymCheckIn.checked_in_at.label("sort_at"),
        GymCheckIn.id.label("ref_id"),
    ).where(GymCheckIn.user_id == user_id)

    route_created_rows = select(
        literal("route_created").label("feed_kind"),
        Route.created_at.label("sort_at"),
        Route.id.label("ref_id"),
    ).where(Route.created_by_user_id == user_id)

    combined = union_all(
        interaction_rows, checkin_rows, route_created_rows
    ).subquery("my_feed")

    total = db.execute(select(func.count()).select_from(combined)).scalar_one()

    page_rows = db.execute(
        select(combined.c.feed_kind, combined.c.sort_at, combined.c.ref_id)
        .order_by(desc(combined.c.sort_at))
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    interaction_route_ids = [
        r.ref_id for r in page_rows if r.feed_kind == "route_interaction"
    ]
    checkin_ids = [r.ref_id for r in page_rows if r.feed_kind == "gym_check_in"]
    created_route_ids = [
        r.ref_id for r in page_rows if r.feed_kind == "route_created"
    ]

    interactions_by_route_id: dict[UUID, RouteUserInteraction] = {}
    if interaction_route_ids:
        loaded = (
            db.execute(
                select(RouteUserInteraction)
                .where(
                    RouteUserInteraction.user_id == user_id,
                    RouteUserInteraction.route_id.in_(interaction_route_ids),
                )
                .options(
                    joinedload(RouteUserInteraction.route).joinedload(Route.gym),
                )
            )
            .scalars()
            .all()
        )
        interactions_by_route_id = {r.route_id: r for r in loaded}

    checkins_by_id: dict[UUID, GymCheckIn] = {}
    if checkin_ids:
        loaded = (
            db.execute(
                select(GymCheckIn)
                .where(GymCheckIn.id.in_(checkin_ids))
                .options(joinedload(GymCheckIn.gym))
            )
            .scalars()
            .all()
        )
        checkins_by_id = {r.id: r for r in loaded}

    created_routes_by_id: dict[UUID, Route] = {}
    if created_route_ids:
        loaded = (
            db.execute(
                select(Route)
                .where(Route.id.in_(created_route_ids))
                .options(joinedload(Route.gym))
            )
            .scalars()
            .all()
        )
        created_routes_by_id = {r.id: r for r in loaded}

    items: list[MyFeedItem] = []
    for row in page_rows:
        if row.feed_kind == "route_interaction":
            rui = interactions_by_route_id.get(row.ref_id)
            if rui is None or rui.route is None:
                continue
            items.append(
                MyFeedItem(
                    kind="route_interaction",
                    occurred_at=rui.updated_at,
                    route_interaction=_interaction_item(
                        db, rui, to_route_mini=to_route_mini
                    ),
                )
            )
        elif row.feed_kind == "route_created":
            route = created_routes_by_id.get(row.ref_id)
            if route is None or route.gym is None:
                continue
            items.append(
                MyFeedItem(
                    kind="route_created",
                    occurred_at=route.created_at,
                    route_created=to_route_mini(route),
                )
            )
        else:
            check_in = checkins_by_id.get(row.ref_id)
            if check_in is None or check_in.gym is None:
                continue
            items.append(
                MyFeedItem(
                    kind="gym_check_in",
                    occurred_at=check_in.checked_in_at,
                    gym_check_in=GymCheckInFeedItem(
                        gym=GymBrief.model_validate(check_in.gym),
                        checked_in_at=check_in.checked_in_at,
                    ),
                )
            )

    return MyFeedListResponse(
        items=items,
        total=int(total),
        page=page,
        page_size=page_size,
    )
