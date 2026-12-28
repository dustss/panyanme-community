"""攀爬计划 API。"""
from datetime import date, timedelta
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional
from app.models import ClimbingPlan, ClimbingPlanRule, Gym, User
from app.models.climbing_plan import PlanStatus, PlanTimeSlot, PlanVisibility
from app.ratelimit import limiter, user_or_ip
from app.schemas.climbing_plan import (
    CityClimbingPlansResponse,
    ClimbingPlanCreate,
    ClimbingPlanListResponse,
    ClimbingPlanOut,
    ClimbingPlanRuleCreate,
    ClimbingPlanRuleListResponse,
    ClimbingPlanRuleOut,
    ClimbingPlanRuleUpdate,
    ClimbingPlanSuggestionsResponse,
    ClimbingPlanTimelineResponse,
    ClimbingPlanUpdate,
    FollowingGymsClimbingPlansResponse,
    GymClimbingPlansGroupedResponse,
    MergePlanGroupRequest,
)
from app.services.climbing_plan import (
    MAX_FUTURE_DAYS,
    can_view_plan,
    create_plan,
    find_user_active_plan_at_slot,
    is_plan_expired,
    list_city_plan_summary,
    list_following_gyms_plans,
    list_gym_plans_grouped,
    list_user_upcoming_plans,
    merge_plans_into_group,
    resolve_slot_times,
    suggest_climbing_partners,
    today_shanghai,
    to_plan_out,
    validate_plan_window,
    GYM_PLANS_WINDOW_DAYS,
    DUPLICATE_PLAN_MESSAGE,
)
from app.services.climbing_plan_rule import (
    build_timeline,
    create_rule,
    delete_rule,
    list_user_rules,
    to_rule_out,
    update_rule,
)

router = APIRouter()


def _get_plan_or_404(db: Session, plan_id: UUID) -> ClimbingPlan:
    plan = db.execute(
        select(ClimbingPlan)
        .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
        .where(ClimbingPlan.id == plan_id)
    ).scalar_one_or_none()
    if plan is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "攀爬计划不存在")
    return plan


@router.post("/climbing-plans", response_model=ClimbingPlanOut)
@limiter.limit(lambda: settings.ratelimit_climbing_plan_create, key_func=user_or_ip)
def post_climbing_plan(
    request: Request,
    body: ClimbingPlanCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    xp_award = None
    try:
        plan = create_plan(
            db,
            user=user,
            gym_id=body.gym_id,
            plan_date=body.plan_date,
            time_slot=body.time_slot,
            starts_at=body.starts_at,
            ends_at=body.ends_at,
            note=body.note,
            visibility=body.visibility,
        )
        from app.services.onboarding import advance_onboarding
        from app.services.xp import merge_xp_award_results

        if user.onboarding_completed_at is None:
            ob = advance_onboarding(db, user=user, action="create_plan")
            xp_award = merge_xp_award_results(ob.get("xp_results") or [])
        db.commit()
        db.refresh(plan, attribute_names=["user", "gym"])
    except LookupError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
    except IntegrityError as e:
        db.rollback()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, DUPLICATE_PLAN_MESSAGE) from e
    out = to_plan_out(plan, viewer_id=user.id, include_share=True)
    if xp_award is not None:
        out = out.model_copy(update={"xp_award": xp_award})
    return out


@router.get(
    "/me/following-gyms/climbing-plans",
    response_model=FollowingGymsClimbingPlansResponse,
)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_following_gyms_climbing_plans(
    request: Request,
    days: int = Query(default=7, ge=1, le=7),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return list_following_gyms_plans(
        db,
        user_id=user.id,
        days=days,
        viewer_id=user.id,
    )


@router.get("/climbing-plans/mine", response_model=ClimbingPlanListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_my_climbing_plans(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    today = today_shanghai()
    rows = db.execute(
        select(ClimbingPlan)
        .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
        .where(
            ClimbingPlan.user_id == user.id,
            ClimbingPlan.status.in_(
                [PlanStatus.active.value, PlanStatus.expired.value, PlanStatus.cancelled.value]
            ),
            ClimbingPlan.plan_date >= today - timedelta(days=7),
        )
        .order_by(ClimbingPlan.plan_date.asc(), ClimbingPlan.created_at.desc())
    ).scalars().all()
    items: list[ClimbingPlanOut] = []
    for p in rows:
        effective_status = p.status
        if p.status == PlanStatus.active.value and is_plan_expired(p):
            effective_status = PlanStatus.expired.value
        if effective_status == PlanStatus.active.value or (
            effective_status == PlanStatus.expired.value
            and p.plan_date >= today - timedelta(days=3)
        ):
            out = to_plan_out(p, viewer_id=user.id, include_share=True)
            if effective_status != p.status:
                out = out.model_copy(update={"status": effective_status})
            items.append(out)
    return ClimbingPlanListResponse(items=items, total=len(items))


@router.get("/climbing-plans/timeline", response_model=ClimbingPlanTimelineResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_climbing_plan_timeline(
    request: Request,
    days: int = Query(default=7, ge=1, le=14),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = build_timeline(db, user_id=user.id, days=days)
    db.commit()
    return result


@router.get("/climbing-plan-rules/mine", response_model=ClimbingPlanRuleListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_my_climbing_plan_rules(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    items = list_user_rules(db, user.id)
    return ClimbingPlanRuleListResponse(items=items, total=len(items))


@router.post("/climbing-plan-rules", response_model=ClimbingPlanRuleOut)
@limiter.limit(lambda: settings.ratelimit_climbing_plan_create, key_func=user_or_ip)
def post_climbing_plan_rule(
    request: Request,
    body: ClimbingPlanRuleCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        rule = create_rule(db, user=user, body=body)
        db.commit()
        db.refresh(rule, attribute_names=["gym"])
    except LookupError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
    return to_rule_out(rule)


@router.patch("/climbing-plan-rules/{rule_id}", response_model=ClimbingPlanRuleOut)
@limiter.limit(lambda: settings.ratelimit_climbing_plan_create, key_func=user_or_ip)
def patch_climbing_plan_rule(
    request: Request,
    rule_id: UUID,
    body: ClimbingPlanRuleUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.execute(
        select(ClimbingPlanRule)
        .options(joinedload(ClimbingPlanRule.gym))
        .where(ClimbingPlanRule.id == rule_id)
    ).scalar_one_or_none()
    if rule is None or rule.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "规则不存在")
    try:
        rule = update_rule(db, rule=rule, body=body)
        db.commit()
        db.refresh(rule, attribute_names=["gym"])
    except LookupError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
    return to_rule_out(rule)


@router.delete("/climbing-plan-rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_climbing_plan_create, key_func=user_or_ip)
def delete_climbing_plan_rule(
    request: Request,
    rule_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rule = db.get(ClimbingPlanRule, rule_id)
    if rule is None or rule.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "规则不存在")
    delete_rule(db, rule=rule)
    db.commit()


@router.get("/climbing-plans/suggestions", response_model=ClimbingPlanSuggestionsResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_climbing_plan_suggestions(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return suggest_climbing_partners(db, viewer=user)


@router.get("/climbing-plans/{plan_id}", response_model=ClimbingPlanOut)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_climbing_plan(
    request: Request,
    plan_id: UUID,
    token: Optional[str] = Query(default=None),
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    plan = _get_plan_or_404(db, plan_id)
    viewer_id = viewer.id if viewer else None
    if not can_view_plan(plan, viewer_id=viewer_id, db=db, share_token=token):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "攀爬计划不存在或无权查看")
    return to_plan_out(
        plan,
        viewer_id=viewer_id,
        include_share=viewer_id == plan.user_id,
    )


@router.get("/climbing-plans/token/{token}", response_model=ClimbingPlanOut)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_climbing_plan_by_token(
    request: Request,
    token: str,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    plan = db.execute(
        select(ClimbingPlan)
        .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
        .where(ClimbingPlan.share_token == token)
    ).scalar_one_or_none()
    if plan is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "链接无效或计划已删除")
    viewer_id = viewer.id if viewer else None
    if not can_view_plan(plan, viewer_id=viewer_id, db=db, share_token=token):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "攀爬计划不存在或无权查看")
    return to_plan_out(plan, viewer_id=viewer_id, include_share=True)


@router.patch("/climbing-plans/{plan_id}", response_model=ClimbingPlanOut)
@limiter.limit(lambda: settings.ratelimit_climbing_plan_create, key_func=user_or_ip)
def patch_climbing_plan(
    request: Request,
    plan_id: UUID,
    body: ClimbingPlanUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = _get_plan_or_404(db, plan_id)
    if plan.user_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "只能编辑自己的计划")
    if plan.rule_id is not None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "重复规则生成的计划不可编辑，请修改规则或取消该次计划",
        )
    if plan.status != PlanStatus.active.value or is_plan_expired(plan):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "计划已结束或已取消，无法编辑")

    plan_date = body.plan_date or plan.plan_date
    time_slot = body.time_slot or plan.time_slot
    try:
        validate_plan_window(plan_date, time_slot)
        starts_at = body.starts_at if body.starts_at is not None else plan.starts_at
        ends_at = body.ends_at if body.ends_at is not None else plan.ends_at
        slot_start, slot_end = resolve_slot_times(
            plan_date, time_slot, starts_at=starts_at, ends_at=ends_at
        )
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e

    if find_user_active_plan_at_slot(
        db,
        user_id=user.id,
        gym_id=plan.gym_id,
        plan_date=plan_date,
        time_slot=time_slot,
        starts_at=starts_at,
        ends_at=ends_at,
        exclude_plan_id=plan.id,
    ):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, DUPLICATE_PLAN_MESSAGE)

    plan.plan_date = plan_date
    plan.time_slot = time_slot
    if time_slot == PlanTimeSlot.custom.value:
        plan.starts_at = slot_start
        plan.ends_at = slot_end
    else:
        plan.starts_at = None
        plan.ends_at = None
    if body.note is not None:
        plan.note = body.note
    if body.visibility is not None:
        plan.visibility = body.visibility
        if body.visibility == PlanVisibility.link_only.value and not plan.share_token:
            from app.services.climbing_plan import generate_share_token

            plan.share_token = generate_share_token()
        elif body.visibility != PlanVisibility.link_only.value:
            plan.share_token = None

    db.commit()
    db.refresh(plan, attribute_names=["user", "gym"])
    return to_plan_out(plan, viewer_id=user.id, include_share=True)


@router.delete("/climbing-plans/{plan_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_climbing_plan_create, key_func=user_or_ip)
def delete_climbing_plan(
    request: Request,
    plan_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = _get_plan_or_404(db, plan_id)
    if plan.user_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "只能取消自己的计划")
    plan.status = PlanStatus.cancelled.value
    db.commit()


@router.post("/climbing-plans/merge-group", response_model=dict)
@limiter.limit(lambda: settings.ratelimit_climbing_plan_create, key_func=user_or_ip)
def post_merge_plan_group(
    request: Request,
    body: MergePlanGroupRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        group_id = merge_plans_into_group(db, plan_ids=body.plan_ids, viewer=user)
        db.commit()
    except LookupError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e
    except PermissionError as e:
        raise HTTPException(status.HTTP_403_FORBIDDEN, str(e)) from e
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
    return {"plan_group_id": str(group_id)}


@router.get("/gyms/{gym_id}/climbing-plans", response_model=GymClimbingPlansGroupedResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_gym_climbing_plans(
    request: Request,
    gym_id: UUID,
    from_date: Optional[date] = Query(default=None),
    to_date: Optional[date] = Query(default=None),
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if gym is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "岩馆不存在")
    today = today_shanghai()
    start = from_date or today
    end = to_date or (today + timedelta(days=GYM_PLANS_WINDOW_DAYS - 1))
    viewer_id = viewer.id if viewer else None
    return list_gym_plans_grouped(
        db,
        gym_id=gym_id,
        from_date=start,
        to_date=end,
        viewer_id=viewer_id,
    )


@router.get("/cities/{city}/climbing-plans", response_model=CityClimbingPlansResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_city_climbing_plans(
    request: Request,
    city: str,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    viewer_id = viewer.id if viewer else None
    return list_city_plan_summary(db, city=city, viewer_id=viewer_id)


@router.get("/users/{username}/climbing-plans", response_model=ClimbingPlanListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_user_climbing_plans(
    request: Request,
    username: str,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    viewer_id = viewer.id if viewer else None
    try:
        items = list_user_upcoming_plans(db, username=username, viewer_id=viewer_id)
    except LookupError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e
    return ClimbingPlanListResponse(items=items, total=len(items))
