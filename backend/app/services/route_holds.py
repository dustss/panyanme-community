"""线路岩点几何的写入与替换。"""
from __future__ import annotations

from typing import Iterable, Optional
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import HoldRole, HoldSource, Route, RouteHold

# 少于这个数量的岩点拼不出一条可解的脑攀线（起步 + 中间 + 结束）。
BRAIN_PUZZLE_MIN_HOLDS = 3


def replace_route_holds(
    db: Session,
    route: Route,
    holds: Iterable[dict],
    *,
    source: HoldSource = HoldSource.sam,
) -> int:
    """整条线路岩点整体替换，保证 ordinal 连续。"""
    for old in db.execute(
        select(RouteHold).where(RouteHold.route_id == route.id)
    ).scalars():
        db.delete(old)
    db.flush()

    n = 0
    for h in holds:
        role_raw = h.get("role") or "normal"
        try:
            role = HoldRole(role_raw)
        except ValueError:
            role = HoldRole.normal
        db.add(
            RouteHold(
                route_id=route.id,
                ordinal=int(h["ordinal"]),
                polygon=h["polygon"],
                cx=float(h["cx"]),
                cy=float(h["cy"]),
                bbox_x=float(h["bbox_x"]),
                bbox_y=float(h["bbox_y"]),
                bbox_w=float(h["bbox_w"]),
                bbox_h=float(h["bbox_h"]),
                area_frac=float(h["area_frac"]),
                role=role,
                source=source,
                rle=h.get("rle"),
            )
        )
        n += 1
    return n


def count_route_holds(db: Session, route_id: UUID) -> int:
    return int(
        db.execute(
            select(func.count()).select_from(RouteHold).where(RouteHold.route_id == route_id)
        ).scalar_one()
    )


def route_has_brain_puzzle(
    db: Session, route_id: UUID, *, min_holds: int = BRAIN_PUZZLE_MIN_HOLDS
) -> bool:
    return count_route_holds(db, route_id) >= min_holds


def hold_counts_for_routes(db: Session, route_ids: list[UUID]) -> dict[UUID, int]:
    if not route_ids:
        return {}
    rows = db.execute(
        select(RouteHold.route_id, func.count())
        .where(RouteHold.route_id.in_(route_ids))
        .group_by(RouteHold.route_id)
    ).all()
    return {rid: int(n) for rid, n in rows}
