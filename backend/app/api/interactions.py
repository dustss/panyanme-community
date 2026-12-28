"""Interaction endpoints (per-route, per-user upsert + comments + admin comment cleanup)."""
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import String, cast, desc, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional, require_admin
from app.gym_permissions import user_is_gym_admin
from app.models import Gym, Route, RouteBetaPost, RouteUserInteraction, User, UserRole
from app.models.beta_media import BetaMediaKind
from app.ratelimit import limiter, user_or_ip
from app.schemas.interaction import (
    AdminCommentItem,
    AdminCommentListResponse,
    BetaPostCreate,
    BetaPostListResponse,
    BetaPostOut,
    BetaVoteOut,
    BetaVoteUpsert,
    CommentListResponse,
    CommentModerateUpdate,
    CommentOut,
    InteractionOut,
    InteractionUpsert,
    MyFeedListResponse,
    TryOut,
)
from app.schemas.user import UserBrief
from app.schemas.beta_media import BetaMediaOut
from app.services import beta_media_service as beta_media_svc
from app.services import beta_post_service as beta_post_svc
from app.services import beta_vote_service as beta_vote_svc
from app.services.beta_stats import interaction_has_visible_beta, is_visible_beta_share
from app.services.my_feed import list_user_feed

router = APIRouter()


def _media_out_list(assets) -> list[BetaMediaOut]:
    return [
        BetaMediaOut(
            id=a.id,
            kind=a.kind.value if isinstance(a.kind, BetaMediaKind) else str(a.kind),  # type: ignore[arg-type]
            public_url=a.public_url or "",
            thumb_url=a.thumb_url,
            mime_type=a.mime_type,
            byte_size=a.byte_size,
            duration_ms=a.duration_ms,
            sort_order=a.sort_order,
        )
        for a in assets
    ]


def _interaction_out(db: Session, rui: RouteUserInteraction) -> InteractionOut:
    media = beta_media_svc.list_ready_media(
        db, user_id=rui.user_id, route_id=rui.route_id
    )
    base = InteractionOut.model_validate(rui)
    return base.model_copy(update={"media": _media_out_list(media)})


def _visible_beta_filter(_route_id: UUID):
    """单线路查询用；route_id 由外层 WHERE 限定，谓词与列表 comment_count 聚合共用。"""
    return interaction_has_visible_beta()


def _ensure_can_moderate_route_beta(db: Session, route: Route, moderator: User) -> None:
    if moderator.role == UserRole.admin:
        return
    if user_is_gym_admin(db, moderator.id, route.gym_id):
        return
    raise HTTPException(
        status.HTTP_403_FORBIDDEN,
        "需要站点管理员或该线路所属岩馆的岩馆管理员权限",
    )


def _to_route_mini(route: Route) -> dict:
    return {
        "id": str(route.id),
        "gym": {
            "id": route.gym.id,
            "name": route.gym.name,
            "city": route.gym.city,
        },
        "title": route.title,
        "difficulty": route.difficulty,
        "setter_name": route.setter_name,
        "holds_color": route.holds_color,
        "status": route.status,
        "image_url": route.image_url,
        "image_thumb_url": route.image_thumb_url or route.image_url,
        "created_at": route.created_at,
    }


@router.put("/routes/{route_id}/interaction", response_model=InteractionOut)
@limiter.limit(lambda: settings.ratelimit_comment, key_func=user_or_ip)
def upsert_interaction(
    request: Request,
    route_id: UUID,
    payload: InteractionUpsert,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # 注：依赖链中的 get_current_user_optional 已经把 user_id 写入 request.state，
    # slowapi 的 user_or_ip key_func 据此对登录用户按用户维度计数。
    route = (
        db.query(Route)
        .options(joinedload(Route.gym))
        .filter(Route.id == route_id)
        .first()
    )
    if not route:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")

    rui = db.get(RouteUserInteraction, (user.id, route_id))
    old_completed = bool(rui.completed) if rui is not None else False
    old_comment = (rui.comment or "").strip() if rui is not None else ""
    old_media_count = (
        len(beta_media_svc.list_ready_media(db, user_id=user.id, route_id=route_id))
        if rui is not None
        else 0
    )

    if rui is None:
        rui = RouteUserInteraction(
            user_id=user.id,
            route_id=route_id,
            completed=False,
            try_count=0,
            comment=None,
        )
        db.add(rui)

    data = payload.model_dump(exclude_unset=True)
    if "completed" in data and data["completed"] is not None:
        rui.completed = bool(data["completed"])
    if "comment" in data:
        if data["comment"] is None or str(data["comment"]).strip() == "":
            rui.comment = None
        else:
            rui.comment = str(data["comment"]).strip()

    if "media_asset_ids" in data:
        ids = data["media_asset_ids"] or []
        beta_media_svc.attach_media_assets(
            db, user_id=user.id, route_id=route_id, media_asset_ids=ids
        )
    elif "comment" in data and (data["comment"] is None or str(data["comment"]).strip() == ""):
        beta_media_svc.delete_all_media_for_interaction(db, user_id=user.id, route_id=route_id)

    new_comment = (rui.comment or "").strip()
    new_media_count = len(
        beta_media_svc.list_ready_media(db, user_id=user.id, route_id=route_id)
    )
    new_completed = bool(rui.completed)
    old_beta_content = is_visible_beta_share(
        comment=old_comment, has_ready_media=old_media_count > 0
    )
    new_beta_content = is_visible_beta_share(
        comment=new_comment, has_ready_media=new_media_count > 0
    )
    if new_beta_content and not old_beta_content and route.created_by_user_id != user.id:
        from app.services.notification_dispatch import notify_route_new_beta

        notify_route_new_beta(db, route=route, actor=user)

    from app.services.xp import grant_xp, merge_xp_award_results
    from app.xp_config import (
        XP_ROUTE_BETA_FIRST,
        XP_ROUTE_COMPLETED_FIRST,
    )

    xp_awards = []
    from app.services.activity import record_activity

    route_payload_base = {
        "route_id": str(route_id),
        "route_title": route.title,
        "gym_id": str(route.gym_id),
        "gym_name": route.gym.name if route.gym else None,
        "gym_city": route.gym.city if route.gym else None,
    }

    if new_completed and not old_completed:
        xp_awards.append(
            grant_xp(
                db,
                user_id=user.id,
                action="route_completed_first",
                dedupe_key=f"route_completed:{route_id}",
                xp_delta=XP_ROUTE_COMPLETED_FIRST,
                ref_route_id=route_id,
            )
        )
        record_activity(
            db,
            user_id=user.id,
            kind="route_completed",
            dedupe_key=f"route_completed:{route_id}",
            occurred_at=rui.updated_at,
            payload=route_payload_base,
        )
    if new_beta_content and not old_beta_content:
        xp_awards.append(
            grant_xp(
                db,
                user_id=user.id,
                action="route_beta_first",
                dedupe_key=f"route_beta_first:{route_id}",
                xp_delta=XP_ROUTE_BETA_FIRST,
                ref_route_id=route_id,
            )
        )
        record_activity(
            db,
            user_id=user.id,
            kind="route_beta",
            dedupe_key=f"route_beta:{route_id}",
            payload=route_payload_base,
        )

    from app.services.challenge_progress import sync_user_gym_challenges
    from app.services.achievements import (
        check_achievements_after_beta,
        check_achievements_after_completion,
    )
    from app.services.onboarding import advance_onboarding

    challenge_awards: list = []
    onboarding_xp: list = []
    if route.gym_id:
        challenge_awards = sync_user_gym_challenges(
            db, user_id=user.id, gym_id=route.gym_id
        )
    if user.onboarding_completed_at is None:
        if new_completed and not old_completed:
            ob = advance_onboarding(
                db, user=user, action="complete_route", route_id=route_id
            )
            onboarding_xp.extend(ob.get("xp_results") or [])
    if new_completed and not old_completed:
        check_achievements_after_completion(db, user_id=user.id)
    if new_beta_content and not old_beta_content:
        check_achievements_after_beta(db, user_id=user.id)

    db.commit()
    db.refresh(rui)
    merged = merge_xp_award_results(xp_awards + onboarding_xp)
    out = _interaction_out(db, rui).model_copy(update={"xp_award": merged})
    if challenge_awards:
        out = out.model_copy(update={"challenge_xp_awards": challenge_awards})
    return out


@router.post("/routes/{route_id}/try", response_model=TryOut)
@limiter.limit(lambda: settings.ratelimit_route_try, key_func=user_or_ip)
def increment_route_try(
    request: Request,
    route_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """每次点击 Try +1；可反复点击。首次 Try 触发 XP / 通知 / 引导。"""
    from uuid import uuid4

    route = (
        db.query(Route)
        .options(joinedload(Route.gym))
        .filter(Route.id == route_id)
        .first()
    )
    if not route:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")

    rui = db.get(RouteUserInteraction, (user.id, route_id))
    if rui is None:
        rui = RouteUserInteraction(
            user_id=user.id,
            route_id=route_id,
            completed=False,
            try_count=0,
            comment=None,
        )
        db.add(rui)
        db.flush()

    old_try_count = int(rui.try_count or 0)
    rui.try_count = old_try_count + 1
    is_first_try = old_try_count == 0

    route_payload_base = {
        "route_id": str(route_id),
        "route_title": route.title,
        "gym_id": str(route.gym_id),
        "gym_name": route.gym.name if route.gym else None,
        "gym_city": route.gym.city if route.gym else None,
    }

    from app.services.activity import record_activity
    from app.services.xp import grant_xp, merge_xp_award_results
    from app.xp_config import XP_ROUTE_TRIED_FIRST

    xp_awards = []
    onboarding_xp: list = []

    record_activity(
        db,
        user_id=user.id,
        kind="route_tried",
        dedupe_key=f"route_tried:{route_id}:{uuid4()}",
        payload=route_payload_base,
        notify_followers=is_first_try,
    )

    if is_first_try:
        if route.created_by_user_id != user.id:
            from app.services.notification_dispatch import notify_route_tried

            notify_route_tried(db, route=route, actor=user)
            xp_awards.append(
                grant_xp(
                    db,
                    user_id=user.id,
                    action="route_tried_first",
                    dedupe_key=f"route_tried:{route_id}",
                    xp_delta=XP_ROUTE_TRIED_FIRST,
                    ref_route_id=route_id,
                )
            )
        if user.onboarding_completed_at is None:
            from app.services.onboarding import advance_onboarding

            ob = advance_onboarding(
                db, user=user, action="try_route", route_id=route_id
            )
            onboarding_xp.extend(ob.get("xp_results") or [])

    if route.gym_id:
        from app.services.challenge_progress import sync_user_gym_challenges

        sync_user_gym_challenges(db, user_id=user.id, gym_id=route.gym_id)

    db.commit()
    db.refresh(rui)

    route_try_count = int(
        db.execute(
            select(func.coalesce(func.sum(RouteUserInteraction.try_count), 0)).where(
                RouteUserInteraction.route_id == route_id
            )
        ).scalar_one()
        or 0
    )
    media = beta_media_svc.list_ready_media(
        db, user_id=user.id, route_id=route_id
    )
    merged = merge_xp_award_results(xp_awards + onboarding_xp)
    return TryOut(
        completed=bool(rui.completed),
        try_count=int(rui.try_count or 0),
        comment=rui.comment,
        updated_at=rui.updated_at,
        route_try_count=route_try_count,
        my_try_count=int(rui.try_count or 0),
        xp_award=merged,
        media=_media_out_list(media),
    )


@router.delete(
    "/routes/{route_id}/interaction",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_my_interaction(
    route_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rui = db.get(RouteUserInteraction, (user.id, route_id))
    if rui is not None:
        beta_media_svc.delete_all_media_for_interaction(db, user_id=user.id, route_id=route_id)
        beta_vote_svc.delete_votes_for_beta_author(
            db, route_id=route_id, author_user_id=user.id, commit=False
        )
        beta_vote_svc.delete_votes_by_voter_on_route(
            db, route_id=route_id, voter_user_id=user.id, commit=False
        )
        db.delete(rui)
        db.commit()
    return None


@router.get("/routes/{route_id}/beta-posts", response_model=BetaPostListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_beta_posts(
    request: Request,
    route_id: UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    """一人可有多条：文字 / 视频 / 挑战摘要，按时间倒序。"""
    route = db.get(Route, route_id)
    if route is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")
    items, total = beta_post_svc.list_beta_posts(
        db,
        route_id=route_id,
        page=page,
        page_size=page_size,
        viewer_id=viewer.id if viewer else None,
    )
    return BetaPostListResponse(
        items=items, total=total, page=page, page_size=page_size
    )


@router.post(
    "/routes/{route_id}/beta-posts",
    response_model=BetaPostOut,
    status_code=status.HTTP_201_CREATED,
)
@limiter.limit(lambda: settings.ratelimit_comment, key_func=user_or_ip)
def create_beta_post(
    request: Request,
    route_id: UUID,
    payload: BetaPostCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """每次调用新增一条帖，不覆盖该用户此前的 Beta。"""
    post = beta_post_svc.create_beta_post(
        db,
        route_id=route_id,
        user_id=user.id,
        source=payload.source or ("video" if payload.media_asset_ids else "text"),
        body_text=payload.body_text,
        media_asset_ids=payload.media_asset_ids,
    )
    items, _ = beta_post_svc.list_beta_posts(
        db, route_id=route_id, page=1, page_size=1, viewer_id=user.id
    )
    # list 按时间倒序，刚创建的应在第一条；若竞态则再查一次单帖
    for it in items:
        if str(it["id"]) == str(post.id):
            return it
    items, _ = beta_post_svc.list_beta_posts(
        db, route_id=route_id, page=1, page_size=50, viewer_id=user.id
    )
    for it in items:
        if str(it["id"]) == str(post.id):
            return it
    raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Created post not found")


@router.put(
    "/routes/{route_id}/beta-posts/{post_id}/vote",
    response_model=BetaVoteOut,
)
@limiter.limit(lambda: settings.ratelimit_beta_vote, key_func=user_or_ip)
def upsert_beta_post_vote(
    request: Request,
    route_id: UUID,
    post_id: UUID,
    payload: BetaVoteUpsert,
    voter: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    post = db.get(RouteBetaPost, post_id)
    if post is None or post.route_id != route_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Beta not found")
    like_count, dislike_count, viewer_vote = beta_post_svc.upsert_post_vote(
        db, post_id=post_id, voter_user_id=voter.id, vote=payload.vote
    )
    return BetaVoteOut(
        like_count=like_count, dislike_count=dislike_count, viewer_vote=viewer_vote
    )


@router.get("/routes/{route_id}/comments", response_model=CommentListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_comments(
    request: Request,
    route_id: UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    sort: str = Query(
        "top",
        description="Beta 列表排序：top=净赞优先（默认），latest=更新时间优先",
    ),
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    route = (
        db.query(Route)
        .options(joinedload(Route.gym))
        .filter(Route.id == route_id)
        .first()
    )
    if route is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")
    if sort not in ("top", "latest"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid sort filter")

    visible = _visible_beta_filter(route_id)
    vote_stats = beta_vote_svc.vote_stats_subquery(route_id)
    score_expr, like_expr, dislike_expr = beta_vote_svc.beta_score_order_exprs(vote_stats)
    base = (
        select(
            RouteUserInteraction,
            like_expr.label("like_count"),
            dislike_expr.label("dislike_count"),
        )
        .outerjoin(
            vote_stats,
            vote_stats.c.beta_author_user_id == RouteUserInteraction.user_id,
        )
        .where(RouteUserInteraction.route_id == route_id, visible)
        .order_by(
            *beta_vote_svc.comment_sort_clauses(
                sort=sort,
                score_expr=score_expr,
                updated_at_col=RouteUserInteraction.updated_at,
            )
        )
    )
    total = db.execute(
        select(func.count())
        .select_from(RouteUserInteraction)
        .where(RouteUserInteraction.route_id == route_id, visible)
    ).scalar_one()
    page_rows = (
        db.execute(
            base.options(joinedload(RouteUserInteraction.user))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .all()
    )
    rows = [row[0] for row in page_rows]
    vote_by_author = {
        row[0].user_id: (int(row[1] or 0), int(row[2] or 0)) for row in page_rows
    }
    user_ids = [r.user_id for r in rows]
    media_map = beta_media_svc.list_ready_media_for_users(db, route_id, user_ids)
    viewer_vote_map: dict = {}
    if viewer is not None and user_ids:
        viewer_vote_map = beta_vote_svc.list_viewer_votes_for_route(
            db,
            route_id=route_id,
            voter_user_id=viewer.id,
            author_user_ids=user_ids,
        )
    items = [
        CommentOut(
            user={
                "id": r.user.id,
                "username": r.user.username,
                "nickname": r.user.nickname,
                "avatar_url": r.user.avatar_url,
            },
            completed=r.completed,
            comment=r.comment or "",
            updated_at=r.updated_at,
            media=_media_out_list(media_map.get(r.user_id, [])),
            like_count=vote_by_author.get(r.user_id, (0, 0))[0],
            dislike_count=vote_by_author.get(r.user_id, (0, 0))[1],
            viewer_vote=viewer_vote_map.get(r.user_id),
        )
        for r in rows
    ]
    return CommentListResponse(
        items=items, total=int(total), page=page, page_size=page_size
    )


@router.put(
    "/routes/{route_id}/comments/{user_id}/vote",
    response_model=BetaVoteOut,
)
@limiter.limit(lambda: settings.ratelimit_beta_vote, key_func=user_or_ip)
def upsert_beta_vote(
    request: Request,
    route_id: UUID,
    user_id: UUID,
    payload: BetaVoteUpsert,
    voter: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    route = db.get(Route, route_id)
    if route is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")
    like_count, dislike_count, viewer_vote = beta_vote_svc.upsert_beta_vote(
        db,
        route_id=route_id,
        beta_author_user_id=user_id,
        voter_user_id=voter.id,
        vote=payload.vote,
    )
    db.commit()
    return BetaVoteOut(
        like_count=like_count,
        dislike_count=dislike_count,
        viewer_vote=viewer_vote,
    )


@router.delete(
    "/routes/{route_id}/comments/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def admin_clear_comment(
    route_id: UUID,
    user_id: UUID,
    moderator: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """站点管理员或岩馆管理员：清空指定用户对某线路的 Beta 文本（保留 completed/try_count）。"""
    route = db.get(Route, route_id)
    if route is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")
    _ensure_can_moderate_route_beta(db, route, moderator)
    rui = db.get(RouteUserInteraction, (user_id, route_id))
    if rui is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Interaction not found")
    rui.comment = None
    beta_media_svc.delete_all_media_for_interaction(db, user_id=user_id, route_id=route_id)
    beta_vote_svc.delete_votes_for_beta_author(
        db, route_id=route_id, author_user_id=user_id, commit=False
    )
    db.commit()
    return None


@router.patch("/routes/{route_id}/comments/{user_id}", response_model=CommentOut)
@limiter.limit(lambda: settings.ratelimit_comment, key_func=user_or_ip)
def moderate_comment_update(
    request: Request,
    route_id: UUID,
    user_id: UUID,
    payload: CommentModerateUpdate,
    moderator: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """站点管理员或岩馆管理员：修改他人 Beta 文本。"""
    route = db.get(Route, route_id)
    if route is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")
    _ensure_can_moderate_route_beta(db, route, moderator)
    rui = db.get(RouteUserInteraction, (user_id, route_id))
    if rui is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Interaction not found")
    rui.comment = payload.comment
    db.commit()
    rui = (
        db.execute(
            select(RouteUserInteraction)
            .where(
                RouteUserInteraction.user_id == user_id,
                RouteUserInteraction.route_id == route_id,
            )
            .options(joinedload(RouteUserInteraction.user))
        )
        .scalar_one()
    )
    if rui.user is None:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "User load failed")
    return CommentOut(
        user=UserBrief.model_validate(rui.user),
        completed=rui.completed,
        comment=rui.comment or "",
        updated_at=rui.updated_at,
        media=_media_out_list(
            beta_media_svc.list_ready_media(db, user_id=rui.user_id, route_id=route_id)
        ),
    )


@router.get("/me/interactions", response_model=MyFeedListResponse)
def my_interactions(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return list_user_feed(
        db,
        user.id,
        page,
        page_size,
        to_route_mini=_to_route_mini,
    )


@router.get("/admin/comments", response_model=AdminCommentListResponse)
def admin_list_comments(
    q: Optional[str] = Query(None, description="模糊搜索：评论内容/用户名/线路名/岩馆名"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = (
        select(RouteUserInteraction)
        .join(Route, Route.id == RouteUserInteraction.route_id)
        .join(Gym, Gym.id == Route.gym_id)
        .join(User, User.id == RouteUserInteraction.user_id)
        .where(
            RouteUserInteraction.comment.isnot(None),
            func.length(func.trim(RouteUserInteraction.comment)) > 0,
        )
        .order_by(desc(RouteUserInteraction.updated_at))
    )
    count_query = (
        select(func.count())
        .select_from(RouteUserInteraction)
        .join(Route, Route.id == RouteUserInteraction.route_id)
        .join(Gym, Gym.id == Route.gym_id)
        .join(User, User.id == RouteUserInteraction.user_id)
        .where(
            RouteUserInteraction.comment.isnot(None),
            func.length(func.trim(RouteUserInteraction.comment)) > 0,
        )
    )
    if q:
        like = f"%{q}%"
        cond = or_(
            RouteUserInteraction.comment.ilike(like),
            User.username.ilike(like),
            User.nickname.ilike(like),
            Route.title.ilike(like),
            Gym.name.ilike(like),
            cast(Route.holds_color, String).ilike(like),
        )
        query = query.where(cond)
        count_query = count_query.where(cond)

    total = db.execute(count_query).scalar_one()
    rows = (
        db.execute(
            query.options(
                joinedload(RouteUserInteraction.user),
                joinedload(RouteUserInteraction.route).joinedload(Route.gym),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    items = [
        AdminCommentItem(
            route=_to_route_mini(r.route),
            user={
                "id": r.user.id,
                "username": r.user.username,
                "nickname": r.user.nickname,
                "avatar_url": r.user.avatar_url,
            },
            completed=r.completed,
            comment=r.comment or "",
            updated_at=r.updated_at,
        )
        for r in rows
        if r.route is not None and r.user is not None
    ]
    return AdminCommentListResponse(
        items=items,
        total=int(total),
        page=page,
        page_size=page_size,
    )
