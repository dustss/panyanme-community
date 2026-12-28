"""新手引导：四项独立任务（资料 / 岩馆 / 线路 / 攀爬计划）。"""
from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import exists, or_, select
from sqlalchemy.orm import Session

from app.models import (
    ClimbingPlan,
    Gym,
    GymCheckIn,
    Route,
    RouteStatus,
    RouteUserInteraction,
    User,
    UserGymFavorite,
)
from app.models.climbing_plan import PlanStatus
from app.services.xp import grant_xp, merge_xp_award_results
from app.xp_config import XP_ONBOARDING_COMPLETE, XP_ONBOARDING_TASK

# onboarding_step 存任务完成位掩码（勿与 ONBOARDING_BITMASK_FLAG=8 重叠）
TASK_GYM = 1
TASK_ROUTE = 2
TASK_PLAN = 4
ONBOARDING_BITMASK_FLAG = 8
TASK_PROFILE = 16
ALL_TASKS = TASK_GYM | TASK_ROUTE | TASK_PLAN | TASK_PROFILE
ONBOARDING_TOTAL = 4
LEGACY_MAX_STEP = 4  # 旧版线性步骤上限

_TASK_BITS: tuple[tuple[int, str], ...] = (
    (TASK_PROFILE, "profile"),
    (TASK_GYM, "gym"),
    (TASK_ROUTE, "route"),
    (TASK_PLAN, "plan"),
)


def _store_mask(mask: int) -> int:
    return (mask & ALL_TASKS) | ONBOARDING_BITMASK_FLAG


def _effective_mask(stored: int) -> int:
    if stored & ONBOARDING_BITMASK_FLAG:
        return stored & ALL_TASKS
    if stored <= LEGACY_MAX_STEP:
        return _legacy_step_mask(stored)
    return stored & ALL_TASKS


def _task_count(mask: int) -> int:
    return bin(mask & ALL_TASKS).count("1")


def _all_tasks_done(mask: int) -> bool:
    return (mask & ALL_TASKS) == ALL_TASKS


def _legacy_step_mask(step: int) -> int:
    """旧版线性 step → 任务位（尽力保留进度）。"""
    mask = 0
    if step >= 1:
        mask |= TASK_GYM
    if step >= 2:
        mask |= TASK_ROUTE
    return mask


def profile_task_done(user: User) -> bool:
    """上传头像或补充个人简介即视为完成（昵称变更由写操作单独触发）。"""
    if user.avatar_url:
        return True
    if (user.bio or "").strip():
        return True
    return False


def _task_definitions(mask: int) -> list[dict[str, Any]]:
    return [
        {
            "key": "profile",
            "title": "定义你自己",
            "description": "上传头像、修改昵称或补充个人简介",
            "done": bool(mask & TASK_PROFILE),
        },
        {
            "key": "gym",
            "title": "认识一座岩馆",
            "description": "新建、关注或打卡任意岩馆",
            "done": bool(mask & TASK_GYM),
        },
        {
            "key": "route",
            "title": "接触一条线路",
            "description": "新建、喜爱或完攀任意线路",
            "done": bool(mask & TASK_ROUTE),
        },
        {
            "key": "plan",
            "title": "安排一次攀爬",
            "description": "设定一条近期攀岩计划",
            "done": bool(mask & TASK_PLAN),
        },
    ]


def _grant_xp_for_new_tasks(
    db: Session, user_id: UUID, old_mask: int, new_mask: int
) -> tuple[list[Any], Any | None]:
    xp_results: list[Any] = []
    for bit, key in _TASK_BITS:
        if (new_mask & bit) and not (old_mask & bit):
            xp_results.append(
                grant_xp(
                    db,
                    user_id=user_id,
                    action="onboarding_task",
                    dedupe_key=f"onboarding_task:{user_id}:{key}",
                    xp_delta=XP_ONBOARDING_TASK,
                )
            )
    xp_award = merge_xp_award_results(xp_results)
    return xp_results, xp_award


def compute_task_mask(db: Session, user: User) -> int:
    mask = 0
    if profile_task_done(user):
        mask |= TASK_PROFILE

    if db.execute(
        select(exists().where(Gym.created_by_user_id == user.id))
    ).scalar():
        mask |= TASK_GYM
    elif db.execute(
        select(exists().where(UserGymFavorite.user_id == user.id))
    ).scalar():
        mask |= TASK_GYM
    elif db.execute(
        select(exists().where(GymCheckIn.user_id == user.id))
    ).scalar():
        mask |= TASK_GYM

    if db.execute(
        select(exists().where(Route.created_by_user_id == user.id))
    ).scalar():
        mask |= TASK_ROUTE
    elif db.execute(
        select(
            exists().where(
                RouteUserInteraction.user_id == user.id,
                or_(
                    RouteUserInteraction.try_count > 0,
                    RouteUserInteraction.completed.is_(True),
                ),
            )
        )
    ).scalar():
        mask |= TASK_ROUTE

    if db.execute(
        select(
            exists().where(
                ClimbingPlan.user_id == user.id,
                ClimbingPlan.status == PlanStatus.active.value,
                ClimbingPlan.plan_date >= date.today(),
            )
        )
    ).scalar():
        mask |= TASK_PLAN
    return mask


def _apply_task_mask(db: Session, user: User, new_mask: int) -> dict[str, Any]:
    old_mask = _effective_mask(int(user.onboarding_step or 0))
    xp_results, xp_award = _grant_xp_for_new_tasks(db, user.id, old_mask, new_mask)
    user.onboarding_step = _store_mask(new_mask)
    db.flush()
    return {
        "status": onboarding_status(user),
        "xp_award": xp_award.model_dump() if xp_award else None,
        "xp_results": xp_results,
    }


def sync_onboarding_from_db(db: Session, user: User) -> Optional[dict[str, Any]]:
    """根据用户实际数据同步任务进度（不自动结束引导）。"""
    if user.onboarding_completed_at is not None:
        return None

    stored = int(user.onboarding_step or 0)
    old_mask = _effective_mask(stored)
    computed = compute_task_mask(db, user)
    merged = old_mask | computed
    if merged == old_mask:
        return None
    return _apply_task_mask(db, user, merged)


def _finalize_onboarding(db: Session, user: User) -> dict[str, Any]:
    """用户手动确认：结束引导（经验已在各任务完成时发放）。"""
    mask = _effective_mask(int(user.onboarding_step or 0))
    if not _all_tasks_done(mask):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "请先完成全部新手任务",
        )
    user.onboarding_step = _store_mask(ALL_TASKS)
    if user.onboarding_completed_at is not None:
        return {
            "status": onboarding_status(user),
            "xp_award": None,
            "xp_results": [],
        }
    user.onboarding_completed_at = datetime.now(timezone.utc)
    xp_results: list[Any] = []
    if XP_ONBOARDING_COMPLETE > 0:
        result = grant_xp(
            db,
            user_id=user.id,
            action="onboarding_complete",
            dedupe_key=f"onboarding_complete:{user.id}",
            xp_delta=XP_ONBOARDING_COMPLETE,
        )
        xp_results.append(result)
    xp_award = merge_xp_award_results(xp_results)
    db.flush()
    return {
        "status": onboarding_status(user),
        "xp_award": xp_award.model_dump() if xp_award else None,
        "xp_results": xp_results,
    }


def onboarding_status(user: User) -> dict[str, Any]:
    done = user.onboarding_completed_at is not None
    mask = ALL_TASKS if done else _effective_mask(int(user.onboarding_step or 0))
    completed_count = ONBOARDING_TOTAL if done else _task_count(mask)
    all_done = _all_tasks_done(mask)
    return {
        "completed": done,
        "ready_to_claim": all_done and not done,
        "step": completed_count,
        "total_steps": ONBOARDING_TOTAL,
        "next_step": None if done or all_done else completed_count + 1,
        "tasks": _task_definitions(mask),
    }


def _mark_task(db: Session, user: User, task_bit: int) -> dict[str, Any]:
    if user.onboarding_completed_at is not None:
        return {"status": onboarding_status(user), "xp_award": None, "xp_results": []}

    old_mask = _effective_mask(int(user.onboarding_step or 0))
    if old_mask & task_bit:
        return {"status": onboarding_status(user), "xp_award": None, "xp_results": []}

    new_mask = old_mask | task_bit
    return _apply_task_mask(db, user, new_mask)


def advance_onboarding(
    db: Session,
    *,
    user: User,
    action: str,
    gym_id: Optional[UUID] = None,
    route_id: Optional[UUID] = None,
) -> dict[str, Any]:
    if user.onboarding_completed_at is not None:
        return {"status": onboarding_status(user), "xp_award": None, "xp_results": []}

    profile_actions = {"upload_avatar", "update_profile", "define_profile"}
    gym_actions = {"create_gym", "favorite_gym", "follow_gym", "check_in"}
    route_actions = {"create_route", "complete_route", "try_route"}
    plan_actions = {"create_plan"}

    if action in profile_actions:
        if action == "update_profile":
            return _mark_task(db, user, TASK_PROFILE)
        if action == "upload_avatar" and user.avatar_url:
            return _mark_task(db, user, TASK_PROFILE)
        if profile_task_done(user):
            return _mark_task(db, user, TASK_PROFILE)
        return {"status": onboarding_status(user), "xp_award": None, "xp_results": []}

    if action in gym_actions:
        if action == "favorite_gym":
            if gym_id is None:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "需要 gym_id")
            gym = db.get(Gym, gym_id)
            if gym is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "岩馆不存在")
            fav = db.execute(
                select(UserGymFavorite).where(
                    UserGymFavorite.user_id == user.id,
                    UserGymFavorite.gym_id == gym_id,
                )
            ).scalar_one_or_none()
            if fav is None:
                db.add(UserGymFavorite(user_id=user.id, gym_id=gym_id))
                db.flush()
        return _mark_task(db, user, TASK_GYM)

    if action in route_actions:
        if action in ("complete_route", "try_route") and route_id is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "需要 route_id")
        if route_id is not None and db.get(Route, route_id) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "线路不存在")
        return _mark_task(db, user, TASK_ROUTE)

    if action in plan_actions:
        return _mark_task(db, user, TASK_PLAN)

    if action == "finish":
        return _finalize_onboarding(db, user)

    if action == "skip":
        user.onboarding_step = _store_mask(ALL_TASKS)
        user.onboarding_completed_at = datetime.now(timezone.utc)
        db.flush()
        return {"status": onboarding_status(user), "xp_award": None, "xp_results": []}

    # 旧版 action 兼容：静默忽略
    if action in ("browse_route", "browse_gym", "write_beta"):
        sync = sync_onboarding_from_db(db, user)
        if sync:
            return sync
        return {"status": onboarding_status(user), "xp_award": None, "xp_results": []}

    raise HTTPException(status.HTTP_400_BAD_REQUEST, f"未知 action: {action}")


def suggest_beginner_route_id(db: Session, *, gym_id: UUID) -> Optional[UUID]:
    row = db.execute(
        select(Route.id)
        .where(
            Route.gym_id == gym_id,
            Route.status == RouteStatus.active,
            Route.is_beginner_friendly.is_(True),
        )
        .order_by(Route.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()
    if row:
        return row
    return db.execute(
        select(Route.id)
        .where(Route.gym_id == gym_id, Route.status == RouteStatus.active)
        .order_by(Route.difficulty.asc(), Route.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()
