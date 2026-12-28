"""Daily job: auto-retire routes by each gym reset cycle."""
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.models import Gym, Route, RouteStatus


def auto_retire_expired_routes(db: Session) -> int:
    """【已停用】按年龄自动 retired。

    保留函数供运维脚本手动调用；日常调度不再执行。
    归档语义：``retired`` = 不在架但仍可浏览/脑攀（博物馆），须由换线事件或人工触发。
    """
    return 0


def auto_retire_expired_routes_legacy(db: Session) -> int:
    """将超过所属岩馆换线周期的 active 线路自动改为 retired（遗留实现）。"""
    candidate_rows = db.execute(
        select(Route.id, Route.created_at, Gym.route_reset_cycle_days)
        .select_from(Route)
        .join(Gym, Gym.id == Route.gym_id)
        .where(
            Route.status == RouteStatus.active,
            Route.created_at <= func.now() - timedelta(days=30),
        )
    ).all()
    if not candidate_rows:
        return 0

    now_utc = datetime.now(timezone.utc)
    expired_ids: list[UUID] = []
    for route_id, created_at, reset_cycle_days in candidate_rows:
        if created_at is None:
            continue
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        if now_utc >= created_at + timedelta(days=int(reset_cycle_days)):
            expired_ids.append(route_id)

    if not expired_ids:
        return 0

    result = db.execute(
        update(Route)
        .where(Route.id.in_(expired_ids), Route.status == RouteStatus.active)
        .values(status=RouteStatus.retired)
    )
    db.commit()
    return int(result.rowcount or 0)


def run_auto_retire_job_once() -> int:
    """创建独立 DB session 执行一次自动下架任务。"""
    db = SessionLocal()
    try:
        return auto_retire_expired_routes(db)
    finally:
        db.close()
