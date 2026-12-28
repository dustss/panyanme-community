"""重复攀爬计划规则：创建、同步实例、时间轴。"""
from __future__ import annotations

from datetime import date, timedelta
from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import ClimbingPlan, ClimbingPlanRule, Gym, User
from app.models.climbing_plan import PlanStatus, PlanVisibility
from app.schemas.climbing_plan import (
    ClimbingPlanRuleCreate,
    ClimbingPlanRuleOut,
    ClimbingPlanRuleUpdate,
    ClimbingPlanTimelineDayOut,
    ClimbingPlanTimelineResponse,
)
from app.schemas.common import GymBrief
from app.services.climbing_plan import (
    DEFAULT_RULE_WEEKS,
    MAX_RULES,
    find_user_active_plan_at_slot,
    generate_share_token,
    resolve_slot_times,
    time_slot_label,
    time_slot_sort_key,
    today_shanghai,
    to_plan_out,
)

WEEKDAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]


def weekday_label(weekday: int) -> str:
    if 0 <= weekday <= 6:
        return WEEKDAY_LABELS[weekday]
    return str(weekday)


def to_rule_out(rule: ClimbingPlanRule) -> ClimbingPlanRuleOut:
    gym_brief = GymBrief.model_validate(rule.gym) if rule.gym else None
    return ClimbingPlanRuleOut(
        id=rule.id,
        user_id=rule.user_id,
        gym_id=rule.gym_id,
        weekday=rule.weekday,
        weekday_label=weekday_label(rule.weekday),
        time_slot=rule.time_slot,
        time_slot_label=time_slot_label(rule.time_slot),
        note=rule.note,
        visibility=rule.visibility,
        weeks_ahead=rule.weeks_ahead,
        is_active=rule.is_active,
        last_generated_through=rule.last_generated_through,
        created_at=rule.created_at,
        updated_at=rule.updated_at,
        gym=gym_brief,
    )


def count_user_rules(db: Session, user_id: UUID) -> int:
    return len(
        db.execute(
            select(ClimbingPlanRule.id).where(
                ClimbingPlanRule.user_id == user_id,
                ClimbingPlanRule.is_active.is_(True),
            )
        ).scalars().all()
    )


def list_user_rules(db: Session, user_id: UUID) -> list[ClimbingPlanRuleOut]:
    rows = db.execute(
        select(ClimbingPlanRule)
        .options(joinedload(ClimbingPlanRule.gym))
        .where(ClimbingPlanRule.user_id == user_id)
        .order_by(ClimbingPlanRule.weekday, ClimbingPlanRule.created_at)
    ).scalars().all()
    return [to_rule_out(r) for r in rows]


def create_rule(
    db: Session,
    *,
    user: User,
    body: ClimbingPlanRuleCreate,
) -> ClimbingPlanRule:
    if body.weekday < 0 or body.weekday > 6:
        raise ValueError("weekday 必须为 0（周一）到 6（周日）")
    gym = db.get(Gym, body.gym_id)
    if gym is None:
        raise LookupError("岩馆不存在")
    weeks = body.weeks_ahead or DEFAULT_RULE_WEEKS
    if weeks < 1 or weeks > 8:
        raise ValueError("weeks_ahead 须在 1–8 之间")
    if count_user_rules(db, user.id) >= MAX_RULES:
        raise ValueError(f"最多同时保留 {MAX_RULES} 条重复规则")

    share_token = None
    visibility = body.visibility
    rule = ClimbingPlanRule(
        user_id=user.id,
        gym_id=body.gym_id,
        weekday=body.weekday,
        time_slot=body.time_slot,
        note=body.note,
        visibility=visibility,
        weeks_ahead=weeks,
        is_active=True,
    )
    db.add(rule)
    db.flush()
    db.refresh(rule, attribute_names=["gym"])
    sync_rule_instances(db, rule)
    return rule


def update_rule(
    db: Session,
    *,
    rule: ClimbingPlanRule,
    body: ClimbingPlanRuleUpdate,
) -> ClimbingPlanRule:
    if body.weekday is not None:
        if body.weekday < 0 or body.weekday > 6:
            raise ValueError("weekday 必须为 0（周一）到 6（周日）")
        rule.weekday = body.weekday
    if body.gym_id is not None:
        gym = db.get(Gym, body.gym_id)
        if gym is None:
            raise LookupError("岩馆不存在")
        rule.gym_id = body.gym_id
    if body.time_slot is not None:
        rule.time_slot = body.time_slot
    if body.note is not None:
        rule.note = body.note
    if body.visibility is not None:
        rule.visibility = body.visibility
    if body.weeks_ahead is not None:
        if body.weeks_ahead < 1 or body.weeks_ahead > 8:
            raise ValueError("weeks_ahead 须在 1–8 之间")
        rule.weeks_ahead = body.weeks_ahead
    if body.is_active is not None:
        rule.is_active = body.is_active
    db.flush()
    if rule.is_active:
        sync_rule_instances(db, rule)
    else:
        _cancel_future_rule_instances(db, rule)
    db.refresh(rule, attribute_names=["gym"])
    return rule


def delete_rule(db: Session, *, rule: ClimbingPlanRule) -> None:
    _cancel_future_rule_instances(db, rule)
    db.delete(rule)


def _cancel_future_rule_instances(db: Session, rule: ClimbingPlanRule) -> None:
    today = today_shanghai()
    rows = db.execute(
        select(ClimbingPlan).where(
            ClimbingPlan.rule_id == rule.id,
            ClimbingPlan.plan_date >= today,
        )
    ).scalars().all()
    for plan in rows:
        db.delete(plan)


def sync_rule_instances(db: Session, rule: ClimbingPlanRule) -> int:
    """为规则生成未来 weeks_ahead 周内的计划实例。返回新建数量。"""
    if not rule.is_active:
        return 0
    today = today_shanghai()
    end_date = today + timedelta(weeks=rule.weeks_ahead)
    _cancel_future_rule_instances(db, rule)
    # 先落库删除，避免 flush 时 INSERT 早于 DELETE 触发 uq_climbing_plans_rule_date
    db.flush()

    created = 0
    d = today
    while d <= end_date:
        if d.weekday() == rule.weekday:
            if find_user_active_plan_at_slot(
                db,
                user_id=rule.user_id,
                gym_id=rule.gym_id,
                plan_date=d,
                time_slot=rule.time_slot,
            ):
                d += timedelta(days=1)
                continue
            share_token = (
                generate_share_token()
                if rule.visibility == PlanVisibility.link_only.value
                else None
            )
            plan = ClimbingPlan(
                user_id=rule.user_id,
                gym_id=rule.gym_id,
                plan_date=d,
                time_slot=rule.time_slot,
                starts_at=None,
                ends_at=None,
                note=rule.note,
                visibility=rule.visibility,
                share_token=share_token,
                status=PlanStatus.active.value,
                rule_id=rule.id,
            )
            db.add(plan)
            created += 1
        d += timedelta(days=1)

    rule.last_generated_through = end_date
    db.flush()
    return created


def refresh_user_rule_instances(db: Session, user_id: UUID) -> None:
    rules = db.execute(
        select(ClimbingPlanRule).where(
            ClimbingPlanRule.user_id == user_id,
            ClimbingPlanRule.is_active.is_(True),
        )
    ).scalars().all()
    today = today_shanghai()
    for rule in rules:
        target_end = today + timedelta(weeks=rule.weeks_ahead)
        if rule.last_generated_through is None or rule.last_generated_through < target_end:
            sync_rule_instances(db, rule)


def build_timeline(
    db: Session,
    *,
    user_id: UUID,
    days: int = 7,
) -> ClimbingPlanTimelineResponse:
    refresh_user_rule_instances(db, user_id)
    today = today_shanghai()
    end = today + timedelta(days=max(1, days) - 1)
    rows = db.execute(
        select(ClimbingPlan)
        .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
        .where(
            ClimbingPlan.user_id == user_id,
            ClimbingPlan.status == PlanStatus.active.value,
            ClimbingPlan.plan_date >= today,
            ClimbingPlan.plan_date <= end,
        )
        .order_by(ClimbingPlan.plan_date, ClimbingPlan.time_slot)
    ).scalars().all()

    from app.services.climbing_plan import is_plan_expired

    active_rows = [p for p in rows if not is_plan_expired(p)]
    active_rows.sort(
        key=lambda p: (p.plan_date, time_slot_sort_key(p.time_slot), p.gym.name if p.gym else "")
    )

    by_date: dict[date, list] = {}
    d = today
    while d <= end:
        by_date[d] = []
        d += timedelta(days=1)

    for plan in active_rows:
        by_date.setdefault(plan.plan_date, []).append(
            to_plan_out(plan, viewer_id=user_id, include_share=True)
        )

    day_items: list[ClimbingPlanTimelineDayOut] = []
    d = today
    while d <= end:
        weekday = d.weekday()
        day_items.append(
            ClimbingPlanTimelineDayOut(
                plan_date=d,
                weekday=weekday,
                weekday_label=weekday_label(weekday),
                is_today=d == today,
                plans=by_date.get(d, []),
            )
        )
        d += timedelta(days=1)

    return ClimbingPlanTimelineResponse(
        from_date=today,
        to_date=end,
        days=days,
        items=day_items,
        total_plans=len(active_rows),
    )
