"""攀爬计划业务逻辑：时段、可见性、聚合、通知。"""
from __future__ import annotations

import secrets
from datetime import date, datetime, timedelta, timezone
from typing import Optional
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models import ActivityKind, ClimbingPlan, Gym, User, UserFollow, UserGymFavorite
from app.models.climbing_plan import (
    PlanStatus,
    PlanTimeSlot,
    PlanVisibility,
)
from app.schemas.climbing_plan import (
    CityClimbingPlanSummaryOut,
    CityClimbingPlansResponse,
    ClimbingPlanGroupOut,
    ClimbingPlanOut,
    ClimbingPlanSuggestionOut,
    ClimbingPlanSuggestionsResponse,
    FollowingGymPlansItem,
    FollowingGymsClimbingPlansResponse,
    GymClimbingPlansGroupedResponse,
)
from app.schemas.common import GymBrief, UserBrief
from app.services.activity import record_activity

SHANGHAI = ZoneInfo("Asia/Shanghai")
MAX_SINGLE_PLANS = 10
MAX_ACTIVE_PLANS = MAX_SINGLE_PLANS  # backward compat name
MAX_RULES = 7
DEFAULT_RULE_WEEKS = 4
MAX_FUTURE_DAYS = 28
GYM_PLANS_WINDOW_DAYS = 7
REMINDER_LEAD = timedelta(hours=2)

# (start_h, start_m), (end_h, end_m) in Asia/Shanghai
_SLOT_RANGES: dict[str, tuple[tuple[int, int], tuple[int, int]]] = {
    PlanTimeSlot.slot_1300_1530.value: ((13, 0), (15, 30)),
    PlanTimeSlot.slot_1531_1800.value: ((15, 31), (18, 0)),
    PlanTimeSlot.slot_1801_plus.value: ((18, 1), (23, 59)),
    PlanTimeSlot.morning.value: ((6, 0), (12, 0)),
    PlanTimeSlot.afternoon.value: ((12, 0), (18, 0)),
    PlanTimeSlot.evening.value: ((18, 0), (23, 59)),
}

_TIME_SLOT_LABELS = {
    PlanTimeSlot.slot_1300_1530.value: "13:00–15:30 到馆",
    PlanTimeSlot.slot_1531_1800.value: "15:31–18:00 到馆",
    PlanTimeSlot.slot_1801_plus.value: "18:01 后到馆",
    PlanTimeSlot.custom.value: "自定义",
    PlanTimeSlot.morning.value: "上午",
    PlanTimeSlot.afternoon.value: "下午",
    PlanTimeSlot.evening.value: "晚上",
}

_TIME_SLOT_ORDER = {
    PlanTimeSlot.slot_1300_1530.value: 1,
    PlanTimeSlot.slot_1531_1800.value: 2,
    PlanTimeSlot.slot_1801_plus.value: 3,
    PlanTimeSlot.morning.value: 0,
    PlanTimeSlot.afternoon.value: 1,
    PlanTimeSlot.evening.value: 2,
    PlanTimeSlot.custom.value: 9,
}


def time_slot_sort_key(slot: str) -> int:
    return _TIME_SLOT_ORDER.get(slot, 5)


def time_slot_label(slot: str) -> str:
    return _TIME_SLOT_LABELS.get(slot, slot)


def today_shanghai() -> date:
    return datetime.now(SHANGHAI).date()


def infer_current_time_slot(*, now: Optional[datetime] = None) -> str:
    """按上海本地时间推断当前所属到馆时段（与前端 PLAN_TIME_SLOTS 一致）。"""
    when = now or datetime.now(SHANGHAI)
    if when.tzinfo is None:
        when = when.replace(tzinfo=SHANGHAI)
    else:
        when = when.astimezone(SHANGHAI)
    minutes = when.hour * 60 + when.minute
    if minutes <= 15 * 60 + 30:
        return PlanTimeSlot.slot_1300_1530.value
    if minutes <= 18 * 60:
        return PlanTimeSlot.slot_1531_1800.value
    return PlanTimeSlot.slot_1801_plus.value


def resolve_slot_times(
    plan_date: date,
    time_slot: str,
    *,
    starts_at: Optional[datetime] = None,
    ends_at: Optional[datetime] = None,
) -> tuple[datetime, datetime]:
    if time_slot == PlanTimeSlot.custom.value:
        if starts_at is None or ends_at is None:
            raise ValueError("自定义时段必须提供 starts_at 与 ends_at")
        if ends_at <= starts_at:
            raise ValueError("结束时间必须晚于开始时间")
        return starts_at, ends_at
    slot_range = _SLOT_RANGES.get(time_slot)
    if slot_range is None:
        raise ValueError(f"未知时段: {time_slot}")
    (sh, sm), (eh, em) = slot_range
    start = datetime(plan_date.year, plan_date.month, plan_date.day, sh, sm, tzinfo=SHANGHAI)
    end = datetime(
        plan_date.year,
        plan_date.month,
        plan_date.day,
        eh,
        em,
        59 if em == 59 else 0,
        tzinfo=SHANGHAI,
    )
    return start, end


def plan_expires_at(plan: ClimbingPlan) -> datetime:
    if plan.ends_at is not None:
        return plan.ends_at
    _, end = resolve_slot_times(plan.plan_date, plan.time_slot)
    return end


def is_plan_expired(plan: ClimbingPlan, *, now: Optional[datetime] = None) -> bool:
    if plan.status == PlanStatus.expired.value:
        return True
    when = now or datetime.now(timezone.utc)
    return plan_expires_at(plan) <= when


def validate_plan_window(plan_date: date, time_slot: str) -> None:
    today = today_shanghai()
    if plan_date < today:
        raise ValueError("计划日期不能早于今天")
    if plan_date > today + timedelta(days=MAX_FUTURE_DAYS):
        raise ValueError(f"计划日期不能超过 {MAX_FUTURE_DAYS} 天")


DUPLICATE_PLAN_MESSAGE = "你已在该时段有攀爬计划"


def find_user_active_plan_at_slot(
    db: Session,
    *,
    user_id: UUID,
    gym_id: UUID,
    plan_date: date,
    time_slot: str,
    starts_at: Optional[datetime] = None,
    ends_at: Optional[datetime] = None,
    exclude_plan_id: Optional[UUID] = None,
) -> Optional[ClimbingPlan]:
    """同一用户在同馆同日期同时段只能有一条未过期 active 计划。"""
    q = select(ClimbingPlan).where(
        ClimbingPlan.user_id == user_id,
        ClimbingPlan.gym_id == gym_id,
        ClimbingPlan.plan_date == plan_date,
        ClimbingPlan.status == PlanStatus.active.value,
    )
    if exclude_plan_id is not None:
        q = q.where(ClimbingPlan.id != exclude_plan_id)
    rows = db.execute(q).scalars().all()
    for plan in rows:
        if is_plan_expired(plan):
            continue
        if time_slot != PlanTimeSlot.custom.value and plan.time_slot != PlanTimeSlot.custom.value:
            if plan.time_slot == time_slot:
                return plan
            continue
        new_start, _ = resolve_slot_times(
            plan_date, time_slot, starts_at=starts_at, ends_at=ends_at
        )
        existing_start, _ = resolve_slot_times(
            plan.plan_date, plan.time_slot, starts_at=plan.starts_at, ends_at=plan.ends_at
        )
        if abs((new_start - existing_start).total_seconds()) <= 2 * 3600:
            return plan
    return None


def _viewer_follows_author(db: Session, *, viewer_id: UUID, author_id: UUID) -> bool:
    if viewer_id == author_id:
        return True
    row = db.execute(
        select(UserFollow.follower_id).where(
            UserFollow.follower_id == viewer_id,
            UserFollow.following_id == author_id,
        )
    ).first()
    return row is not None


def can_view_plan(
    plan: ClimbingPlan,
    *,
    viewer_id: Optional[UUID],
    db: Session,
    share_token: Optional[str] = None,
) -> bool:
    if plan.status == PlanStatus.cancelled.value:
        return viewer_id == plan.user_id
    if viewer_id == plan.user_id:
        return True
    if plan.visibility == PlanVisibility.public.value:
        return True
    if plan.visibility == PlanVisibility.link_only.value:
        return bool(share_token and plan.share_token and share_token == plan.share_token)
    if plan.visibility == PlanVisibility.followers.value:
        if viewer_id is None:
            return False
        return _viewer_follows_author(db, viewer_id=viewer_id, author_id=plan.user_id)
    return False


def _share_path(plan: ClimbingPlan) -> str:
    if plan.visibility == PlanVisibility.link_only.value and plan.share_token:
        return f"/plans/t/{plan.share_token}"
    return f"/plans/{plan.id}"


def to_plan_out(
    plan: ClimbingPlan,
    *,
    viewer_id: Optional[UUID] = None,
    include_share: bool = False,
) -> ClimbingPlanOut:
    user_brief = UserBrief.model_validate(plan.user) if plan.user else None
    gym_brief = GymBrief.model_validate(plan.gym) if plan.gym else None
    return ClimbingPlanOut(
        id=plan.id,
        user_id=plan.user_id,
        gym_id=plan.gym_id,
        plan_date=plan.plan_date,
        time_slot=plan.time_slot,
        time_slot_label=time_slot_label(plan.time_slot),
        starts_at=plan.starts_at,
        ends_at=plan.ends_at,
        note=plan.note,
        visibility=plan.visibility,
        share_token=plan.share_token if include_share else None,
        status=plan.status,
        plan_group_id=plan.plan_group_id,
        rule_id=plan.rule_id,
        source="rule" if plan.rule_id else "single",
        created_at=plan.created_at,
        updated_at=plan.updated_at,
        user=user_brief,
        gym=gym_brief,
        is_mine=viewer_id == plan.user_id if viewer_id else False,
        share_path=_share_path(plan) if include_share or viewer_id == plan.user_id else _share_path(plan),
    )


def count_single_future_plans(db: Session, user_id: UUID) -> int:
    today = today_shanghai()
    rows = db.execute(
        select(ClimbingPlan).where(
            ClimbingPlan.user_id == user_id,
            ClimbingPlan.rule_id.is_(None),
            ClimbingPlan.status == PlanStatus.active.value,
            ClimbingPlan.plan_date >= today,
        )
    ).scalars().all()
    return sum(1 for p in rows if not is_plan_expired(p))


def count_active_future_plans(db: Session, user_id: UUID) -> int:
    return count_single_future_plans(db, user_id)


def generate_share_token() -> str:
    return secrets.token_urlsafe(24)


def create_plan(
    db: Session,
    *,
    user: User,
    gym_id: UUID,
    plan_date: date,
    time_slot: str,
    starts_at: Optional[datetime],
    ends_at: Optional[datetime],
    note: Optional[str],
    visibility: str,
) -> ClimbingPlan:
    gym = db.get(Gym, gym_id)
    if gym is None:
        raise LookupError("岩馆不存在")
    validate_plan_window(plan_date, time_slot)
    if find_user_active_plan_at_slot(
        db,
        user_id=user.id,
        gym_id=gym_id,
        plan_date=plan_date,
        time_slot=time_slot,
        starts_at=starts_at,
        ends_at=ends_at,
    ):
        raise ValueError(DUPLICATE_PLAN_MESSAGE)
    if count_single_future_plans(db, user.id) >= MAX_SINGLE_PLANS:
        raise ValueError(f"最多同时保留 {MAX_SINGLE_PLANS} 条单次未来攀爬计划")
    slot_start, slot_end = resolve_slot_times(
        plan_date, time_slot, starts_at=starts_at, ends_at=ends_at
    )
    share_token = generate_share_token() if visibility == PlanVisibility.link_only.value else None
    plan = ClimbingPlan(
        user_id=user.id,
        gym_id=gym_id,
        plan_date=plan_date,
        time_slot=time_slot,
        starts_at=slot_start if time_slot == PlanTimeSlot.custom.value else None,
        ends_at=slot_end if time_slot == PlanTimeSlot.custom.value else None,
        note=note,
        visibility=visibility,
        share_token=share_token,
        status=PlanStatus.active.value,
    )
    db.add(plan)
    db.flush()
    db.refresh(plan, attribute_names=["user", "gym"])

    record_activity(
        db,
        user_id=user.id,
        kind=ActivityKind.climbing_plan_created.value,
        dedupe_key=f"climbing_plan:{plan.id}",
        payload={
            "plan_id": str(plan.id),
            "gym_id": str(gym.id),
            "gym_name": gym.name,
            "plan_date": plan.plan_date.isoformat(),
            "time_slot": plan.time_slot,
            "time_slot_label": time_slot_label(plan.time_slot),
        },
    )
    _notify_plan_overlaps(db, plan=plan, actor=user)
    _auto_group_overlapping_plans(db, plan=plan)
    return plan


def _auto_group_overlapping_plans(db: Session, *, plan: ClimbingPlan) -> None:
    """同馆同时段的计划自动共享 plan_group_id（轻量小组标识）。"""
    others = db.execute(
        select(ClimbingPlan).where(
            ClimbingPlan.gym_id == plan.gym_id,
            ClimbingPlan.status == PlanStatus.active.value,
            ClimbingPlan.plan_date == plan.plan_date,
            ClimbingPlan.id != plan.id,
        )
    ).scalars().all()
    overlapping = [o for o in others if not is_plan_expired(o) and _same_slot(plan, o)]
    if not overlapping:
        return
    group_id = plan.plan_group_id
    for other in overlapping:
        if other.plan_group_id:
            group_id = group_id or other.plan_group_id
            break
    group_id = group_id or plan.id
    plan.plan_group_id = group_id
    for other in overlapping:
        other.plan_group_id = group_id
    db.flush()


def _same_slot(a: ClimbingPlan, b: ClimbingPlan) -> bool:
    if a.gym_id != b.gym_id or a.plan_date != b.plan_date:
        return False
    if a.time_slot != PlanTimeSlot.custom.value and b.time_slot != PlanTimeSlot.custom.value:
        return a.time_slot == b.time_slot
    a_start, _ = resolve_slot_times(
        a.plan_date, a.time_slot, starts_at=a.starts_at, ends_at=a.ends_at
    )
    b_start, _ = resolve_slot_times(
        b.plan_date, b.time_slot, starts_at=b.starts_at, ends_at=b.ends_at
    )
    return abs((a_start - b_start).total_seconds()) <= 2 * 3600


def _notify_plan_overlaps(db: Session, *, plan: ClimbingPlan, actor: User) -> None:
    from app.services.notification_dispatch import notify_plan_overlap

    others = db.execute(
        select(ClimbingPlan)
        .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
        .where(
            ClimbingPlan.gym_id == plan.gym_id,
            ClimbingPlan.status == PlanStatus.active.value,
            ClimbingPlan.plan_date == plan.plan_date,
            ClimbingPlan.user_id != actor.id,
        )
    ).scalars().all()
    gym = plan.gym or db.get(Gym, plan.gym_id)
    if gym is None:
        return
    for other in others:
        if is_plan_expired(other):
            continue
        if not _same_slot(plan, other):
            continue
        notify_plan_overlap(
            db,
            recipient_id=other.user_id,
            actor=actor,
            gym=gym,
            plan=plan,
        )
        if _viewer_follows_author(db, viewer_id=actor.id, author_id=other.user_id):
            notify_plan_overlap(
                db,
                recipient_id=actor.id,
                actor=other.user,
                gym=gym,
                plan=other,
            )


def _visible_plans_query(
    db: Session,
    *,
    gym_id: Optional[UUID] = None,
    user_id: Optional[UUID] = None,
    city: Optional[str] = None,
    from_date: date,
    to_date: date,
    viewer_id: Optional[UUID],
):
    q = (
        select(ClimbingPlan)
        .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
        .where(
            ClimbingPlan.status == PlanStatus.active.value,
            ClimbingPlan.plan_date >= from_date,
            ClimbingPlan.plan_date <= to_date,
        )
    )
    if gym_id is not None:
        q = q.where(ClimbingPlan.gym_id == gym_id)
    if user_id is not None:
        q = q.where(ClimbingPlan.user_id == user_id)
    if city is not None:
        q = q.join(Gym, Gym.id == ClimbingPlan.gym_id).where(Gym.city == city)
    rows = db.execute(q.order_by(ClimbingPlan.plan_date, ClimbingPlan.time_slot)).scalars().all()
    visible: list[ClimbingPlan] = []
    for plan in rows:
        if is_plan_expired(plan):
            continue
        if can_view_plan(plan, viewer_id=viewer_id, db=db):
            visible.append(plan)
    return visible


def list_gym_plans_grouped(
    db: Session,
    *,
    gym_id: UUID,
    from_date: date,
    to_date: date,
    viewer_id: Optional[UUID],
) -> GymClimbingPlansGroupedResponse:
    plans = _visible_plans_query(
        db,
        gym_id=gym_id,
        from_date=from_date,
        to_date=to_date,
        viewer_id=viewer_id,
    )
    groups_map: dict[tuple, list[ClimbingPlan]] = {}
    for plan in plans:
        if plan.time_slot == PlanTimeSlot.custom.value:
            key = (plan.plan_date, plan.time_slot, plan.starts_at, plan.ends_at)
        else:
            key = (plan.plan_date, plan.time_slot, None, None)
        groups_map.setdefault(key, []).append(plan)

    groups: list[ClimbingPlanGroupOut] = []
    for key, group_plans in sorted(groups_map.items(), key=lambda x: (x[0][0], x[0][1])):
        plan_date, time_slot, starts_at, ends_at = key
        if starts_at is None and time_slot != PlanTimeSlot.custom.value:
            starts_at, ends_at = resolve_slot_times(plan_date, time_slot)
        groups.append(
            ClimbingPlanGroupOut(
                plan_date=plan_date,
                time_slot=time_slot,
                starts_at=starts_at,
                ends_at=ends_at,
                count=len(group_plans),
                plans=[
                    to_plan_out(p, viewer_id=viewer_id)
                    for p in sorted(group_plans, key=lambda p: p.created_at)
                ],
            )
        )
    return GymClimbingPlansGroupedResponse(
        groups=groups,
        total_plans=len(plans),
    )


def list_following_gyms_plans(
    db: Session,
    *,
    user_id: UUID,
    days: int = GYM_PLANS_WINDOW_DAYS,
    viewer_id: Optional[UUID],
) -> FollowingGymsClimbingPlansResponse:
    """登录用户关注的岩馆，近 N 天公开/可见约爬计划。"""
    days = max(1, min(days, GYM_PLANS_WINDOW_DAYS))
    today = today_shanghai()
    end = today + timedelta(days=days - 1)

    gym_rows = (
        db.execute(
            select(Gym)
            .join(UserGymFavorite, UserGymFavorite.gym_id == Gym.id)
            .where(UserGymFavorite.user_id == user_id)
            .order_by(UserGymFavorite.created_at.desc())
        )
        .scalars()
        .all()
    )

    gym_items: list[FollowingGymPlansItem] = []
    total_plans = 0
    for gym in gym_rows:
        grouped = list_gym_plans_grouped(
            db,
            gym_id=gym.id,
            from_date=today,
            to_date=end,
            viewer_id=viewer_id,
        )
        if grouped.total_plans <= 0:
            continue
        gym_items.append(
            FollowingGymPlansItem(
                gym=GymBrief.model_validate(gym),
                groups=grouped.groups,
                total_plans=grouped.total_plans,
            )
        )
        total_plans += grouped.total_plans

    return FollowingGymsClimbingPlansResponse(
        from_date=today,
        to_date=end,
        days=days,
        gyms=gym_items,
        total_plans=total_plans,
    )


def list_user_upcoming_plans(
    db: Session,
    *,
    username: str,
    viewer_id: Optional[UUID],
    limit: int = 10,
) -> list[ClimbingPlanOut]:
    user = db.execute(select(User).where(User.username == username)).scalar_one_or_none()
    if user is None:
        raise LookupError("用户不存在")
    today = today_shanghai()
    to_date = today + timedelta(days=MAX_FUTURE_DAYS)
    if viewer_id == user.id:
        q = (
            select(ClimbingPlan)
            .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
            .where(
                ClimbingPlan.user_id == user.id,
                ClimbingPlan.status == PlanStatus.active.value,
                ClimbingPlan.plan_date >= today,
                ClimbingPlan.plan_date <= to_date,
            )
            .order_by(ClimbingPlan.plan_date, ClimbingPlan.time_slot)
            .limit(limit)
        )
        plans = [p for p in db.execute(q).scalars().all() if not is_plan_expired(p)]
    else:
        plans_raw = _visible_plans_query(
            db,
            user_id=user.id,
            from_date=today,
            to_date=to_date,
            viewer_id=viewer_id,
        )
        plans = plans_raw[:limit]
    return [to_plan_out(p, viewer_id=viewer_id) for p in plans]


def list_city_plan_summary(
    db: Session,
    *,
    city: str,
    viewer_id: Optional[UUID],
) -> CityClimbingPlansResponse:
    today = today_shanghai()
    to_date = today + timedelta(days=7)
    plans = _visible_plans_query(
        db,
        city=city,
        from_date=today,
        to_date=to_date,
        viewer_id=viewer_id,
    )
    by_gym: dict[UUID, list[ClimbingPlan]] = {}
    for plan in plans:
        by_gym.setdefault(plan.gym_id, []).append(plan)

    items: list[CityClimbingPlanSummaryOut] = []
    for gym_id, gym_plans in by_gym.items():
        gym = gym_plans[0].gym or db.get(Gym, gym_id)
        if gym is None:
            continue
        group_keys = set()
        for p in gym_plans:
            if p.time_slot == PlanTimeSlot.custom.value:
                group_keys.add((p.plan_date, p.time_slot, p.starts_at, p.ends_at))
            else:
                group_keys.add((p.plan_date, p.time_slot, None, None))
        items.append(
            CityClimbingPlanSummaryOut(
                gym=GymBrief.model_validate(gym),
                group_count=len(group_keys),
                plan_count=len(gym_plans),
            )
        )
    items.sort(key=lambda x: (-x.plan_count, x.gym.name))
    return CityClimbingPlansResponse(city=city, items=items)


def suggest_climbing_partners(
    db: Session,
    *,
    viewer: User,
    limit: int = 10,
) -> ClimbingPlanSuggestionsResponse:
    today = today_shanghai()
    to_date = today + timedelta(days=MAX_FUTURE_DAYS)
    my_plans = _visible_plans_query(
        db,
        user_id=viewer.id,
        from_date=today,
        to_date=to_date,
        viewer_id=viewer.id,
    )
    if not my_plans:
        return ClimbingPlanSuggestionsResponse(items=[])

    following_ids = list(
        db.execute(
            select(UserFollow.following_id).where(UserFollow.follower_id == viewer.id)
        ).scalars()
    )
    candidate_q = (
        select(ClimbingPlan)
        .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
        .where(
            ClimbingPlan.user_id != viewer.id,
            ClimbingPlan.status == PlanStatus.active.value,
            ClimbingPlan.visibility == PlanVisibility.public.value,
            ClimbingPlan.plan_date >= today,
            ClimbingPlan.plan_date <= to_date,
        )
    )
    if following_ids:
        candidate_q = candidate_q.where(
            or_(
                ClimbingPlan.user_id.in_(following_ids),
                ClimbingPlan.gym_id.in_(
                    select(ClimbingPlan.gym_id).where(ClimbingPlan.user_id == viewer.id)
                ),
            )
        )
    candidates = db.execute(candidate_q).scalars().all()

    seen_users: set[UUID] = set()
    items: list[ClimbingPlanSuggestionOut] = []
    for my_plan in my_plans:
        for other in candidates:
            if other.user_id in seen_users:
                continue
            if is_plan_expired(other):
                continue
            if not _same_slot(my_plan, other):
                continue
            reason = "同馆同时段"
            if other.user_id in following_ids:
                reason = "你关注的人也在同一时段"
            items.append(
                ClimbingPlanSuggestionOut(
                    user=UserBrief.model_validate(other.user),
                    plan=to_plan_out(other, viewer_id=viewer.id),
                    reason=reason,
                )
            )
            seen_users.add(other.user_id)
            if len(items) >= limit:
                return ClimbingPlanSuggestionsResponse(items=items)
    return ClimbingPlanSuggestionsResponse(items=items)


def merge_plans_into_group(
    db: Session,
    *,
    plan_ids: list[UUID],
    viewer: User,
) -> UUID:
    if len(plan_ids) < 2:
        raise ValueError("至少选择两条计划才能合并")
    plans = db.execute(
        select(ClimbingPlan).where(ClimbingPlan.id.in_(plan_ids))
    ).scalars().all()
    if len(plans) != len(plan_ids):
        raise LookupError("部分计划不存在")
    if any(p.user_id != viewer.id for p in plans):
        raise PermissionError("只能合并自己的计划")
    first = plans[0]
    for p in plans[1:]:
        if not _same_slot(first, p):
            raise ValueError("只能合并同馆同时段的计划")
    group_id = first.plan_group_id or first.id
    for p in plans:
        p.plan_group_id = group_id
    db.flush()
    return group_id


def expire_stale_plans(db: Session) -> int:
    today = today_shanghai()
    rows = db.execute(
        select(ClimbingPlan).where(
            ClimbingPlan.status == PlanStatus.active.value,
            ClimbingPlan.plan_date <= today + timedelta(days=1),
        )
    ).scalars().all()
    count = 0
    for plan in rows:
        if is_plan_expired(plan):
            plan.status = PlanStatus.expired.value
            count += 1
    return count


def send_plan_reminders(db: Session) -> int:
    from app.services.notification_dispatch import notify_plan_reminder

    now = datetime.now(timezone.utc)
    window_end = now + REMINDER_LEAD
    rows = db.execute(
        select(ClimbingPlan)
        .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
        .where(
            ClimbingPlan.status == PlanStatus.active.value,
            ClimbingPlan.reminder_sent_at.is_(None),
        )
    ).scalars().all()
    sent = 0
    for plan in rows:
        if is_plan_expired(plan):
            continue
        start, _ = resolve_slot_times(
            plan.plan_date,
            plan.time_slot,
            starts_at=plan.starts_at,
            ends_at=plan.ends_at,
        )
        start_utc = start.astimezone(timezone.utc)
        if now <= start_utc <= window_end:
            gym = plan.gym or db.get(Gym, plan.gym_id)
            if gym is None:
                continue
            notify_plan_reminder(db, recipient_id=plan.user_id, gym=gym, plan=plan)
            plan.reminder_sent_at = now
            sent += 1
    return sent
