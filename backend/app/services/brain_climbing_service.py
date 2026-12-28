"""脑攀题库的查询与共识聚合。

设计取向：**不存在标准答案**。同一条线路不同身高、不同强项的人会用完全不同的 beta，
所以揭晓页给的是「大家怎么爬」的分布，而不是对错判定。
"""
from __future__ import annotations

import json
from collections import Counter, defaultdict
from typing import Optional
from uuid import UUID

from sqlalchemy import Select, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.models import (
    Gym,
    Route,
    RouteHold,
    RouteSolution,
    RouteStatus,
    RouteUserInteraction,
    User,
)
from app.models.route_solution import Limb
from app.schemas.brain_climbing import wall_cell, wall_cell_center
from app.schemas.common import UserBrief
from app.services.brain_solution_eval import scores_from_holds_and_moves
from app.services import brain_solution_vote as solution_vote_svc
from app.services.follow import is_following

# 少于这个岩点数不足以构成有意思的解题
MIN_HOLDS_FOR_PUZZLE = 3
# 揭晓页最多展示几条主流解法
POPULAR_LIMIT = 3
# 揭晓页可供排序的解法条数上限
SOLUTIONS_SORT_LIMIT = 60
# 少于这么多份解法就不给稀有度判定：样本太少，说「你的解法很独特」是误导
MIN_SOLUTIONS_FOR_VERDICT = 3

SOLUTION_SORTS = {
    "recent",
    "feasibility",
    "stability",
    "intensity",
    "intensity_asc",
    "moves",
}

_HAND_LIMBS = {Limb.LH.value, Limb.RH.value}

# 解法 + 作者 User，共识聚合与列表共用
_Author = tuple["RouteSolution", "User"]


def _hold_count_subq():
    return (
        select(RouteHold.route_id, func.count().label("n"))
        .group_by(RouteHold.route_id)
        .subquery()
    )


def _solution_count_subq():
    return (
        select(RouteSolution.route_id, func.count().label("n"))
        .group_by(RouteSolution.route_id)
        .subquery()
    )


def list_puzzles(
    db: Session,
    *,
    viewer_id: Optional[UUID],
    page: int,
    page_size: int,
    city: Optional[str] = None,
    gym_id: Optional[UUID] = None,
    difficulty: Optional[str] = None,
    unsolved_only: bool = False,
    retired_only: bool = False,
) -> tuple[list[dict], int]:
    hc = _hold_count_subq()
    sc = _solution_count_subq()

    solved_subq = (
        select(RouteSolution.route_id)
        .where(RouteSolution.user_id == viewer_id)
        .subquery()
        if viewer_id
        else None
    )

    stmt: Select = (
        select(
            Route,
            Gym.name,
            Gym.city,
            hc.c.n,
            func.coalesce(sc.c.n, 0),
        )
        .join(Gym, Gym.id == Route.gym_id)
        .join(hc, hc.c.route_id == Route.id)
        .outerjoin(sc, sc.c.route_id == Route.id)
        .where(hc.c.n >= MIN_HOLDS_FOR_PUZZLE)
    )
    if city:
        stmt = stmt.where(Gym.city == city)
    if gym_id:
        stmt = stmt.where(Route.gym_id == gym_id)
    if difficulty:
        stmt = stmt.where(Route.difficulty == difficulty)
    if retired_only:
        stmt = stmt.where(Route.status == RouteStatus.retired)
    if unsolved_only and solved_subq is not None:
        stmt = stmt.where(Route.id.not_in(select(solved_subq.c.route_id)))

    total = db.execute(
        select(func.count()).select_from(stmt.order_by(None).subquery())
    ).scalar_one()

    # 有人解过的排前面，其次岩点多的：题库冷启动时既避免连续撞上无人问津的题，
    # 也避免开篇就是三五个岩点的单薄题目——那种撑不起第一印象。
    rows = db.execute(
        stmt.order_by(
            func.coalesce(sc.c.n, 0).desc(), hc.c.n.desc(), Route.created_at.desc()
        )
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    solved_ids: set[UUID] = set()
    if viewer_id and rows:
        solved_ids = set(
            db.execute(
                select(RouteSolution.route_id).where(
                    RouteSolution.user_id == viewer_id,
                    RouteSolution.route_id.in_([r[0].id for r in rows]),
                )
            ).scalars()
        )

    items = [
        {
            "route_id": route.id,
            "title": route.title,
            "difficulty": route.difficulty.value,
            "holds_color": route.holds_color.value if route.holds_color else None,
            "gym_name": gym_name,
            "gym_city": gym_city,
            "image_url": route.image_url,
            "image_thumb_url": route.image_thumb_url,
            "hold_count": hold_n,
            "solution_count": sol_n,
            "is_retired": route.status == RouteStatus.retired,
            "solved_by_me": route.id in solved_ids,
        }
        for route, gym_name, gym_city, hold_n, sol_n in rows
    ]
    return items, total


# 每人每题对外可管理的解法槽位数（历史行可更多，进题/交卷只认最近去重后的至多 3 条）
MAX_USER_SOLUTION_SLOTS = 3


class SolutionSlotsFullError(Exception):
    """活跃槽已满且新序列签名不同，需指定覆盖哪一条。"""

    def __init__(self, slots: list[RouteSolution]):
        self.slots = slots
        super().__init__("已有 3 套解法，请选择要覆盖的一套")


def _list_user_solutions(
    db: Session, route_id: UUID, user_id: UUID, *, limit: Optional[int] = None
) -> list[RouteSolution]:
    stmt = (
        select(RouteSolution)
        .where(
            RouteSolution.route_id == route_id,
            RouteSolution.user_id == user_id,
        )
        .order_by(RouteSolution.created_at.desc())
    )
    if limit is not None:
        stmt = stmt.limit(limit)
    return list(db.execute(stmt).scalars().all())


def get_puzzle(db: Session, route_id: UUID, viewer_id: Optional[UUID]) -> Optional[dict]:
    row = db.execute(
        select(Route, Gym.name, Gym.city)
        .join(Gym, Gym.id == Route.gym_id)
        .where(Route.id == route_id)
        .options(selectinload(Route.holds))
    ).first()
    if not row:
        return None
    route, gym_name, gym_city = row
    if len(route.holds) < MIN_HOLDS_FOR_PUZZLE:
        return None

    solution_count = db.execute(
        select(func.count()).select_from(RouteSolution).where(
            RouteSolution.route_id == route_id
        )
    ).scalar_one()
    solved_by_me = bool(viewer_id) and db.execute(
        select(func.count()).select_from(RouteSolution).where(
            RouteSolution.route_id == route_id, RouteSolution.user_id == viewer_id
        )
    ).scalar_one() > 0

    my_solutions: list[dict] = []
    my_solution = None
    if viewer_id:
        author = db.get(User, viewer_id)
        if author:
            slots = _list_user_solutions(
                db, route_id, viewer_id, limit=MAX_USER_SOLUTION_SLOTS
            )
            my_solutions = [_solution_out(sol, author) for sol in slots]
            if my_solutions:
                my_solution = my_solutions[0]

    return {
        "route_id": route.id,
        "title": route.title,
        "difficulty": route.difficulty.value,
        "holds_color": route.holds_color.value if route.holds_color else None,
        "setter_name": route.setter_name,
        "gym_name": gym_name,
        "gym_city": gym_city,
        "image_url": route.image_url,
        "image_thumb_url": route.image_thumb_url,
        "hold_count": len(route.holds),
        "solution_count": solution_count,
        "is_retired": route.status == RouteStatus.retired,
        "solved_by_me": solved_by_me,
        "holds": route.holds,
        "my_solution": my_solution,
        "my_solutions": my_solutions,
    }


def _load_hold_dicts(db: Session, route_id: UUID) -> list[dict]:
    rows = db.execute(
        select(RouteHold.ordinal, RouteHold.cx, RouteHold.cy).where(
            RouteHold.route_id == route_id
        )
    ).all()
    return [{"ordinal": o, "cx": float(cx), "cy": float(cy)} for o, cx, cy in rows]


def _apply_scores(sol: RouteSolution, scores: Optional[dict[str, int]]) -> None:
    if not scores:
        return
    sol.feasibility_score = scores["feasibility"]
    sol.stability_score = scores["stability"]
    sol.intensity_score = scores["intensity"]


def ensure_solution_scores(
    db: Session, sol: RouteSolution, holds: Optional[list[dict]] = None
) -> RouteSolution:
    """若三项分数有空缺则按当前算法回填。"""
    if (
        sol.feasibility_score is not None
        and sol.stability_score is not None
        and sol.intensity_score is not None
    ):
        return sol
    hold_dicts = holds if holds is not None else _load_hold_dicts(db, sol.route_id)
    _apply_scores(sol, scores_from_holds_and_moves(hold_dicts, sol.moves or []))
    return sol


def submit_solution(
    db: Session,
    *,
    route_id: UUID,
    user_id: UUID,
    moves: list[dict],
    duration_ms: Optional[int],
    replace_solution_id: Optional[UUID] = None,
) -> RouteSolution:
    """写入该用户在这条线路上的解法：签名相同则更新；否则最多保留 3 个活跃槽。"""
    hold_dicts = _load_hold_dicts(db, route_id)
    valid_ordinals = {h["ordinal"] for h in hold_dicts}
    if len(valid_ordinals) < MIN_HOLDS_FOR_PUZZLE:
        raise ValueError("这条线路的岩点数据不足，暂时不能交卷")
    # 只有踩岩点的步需要对齐 ordinal；墙面点与悬空不引用岩点
    atoms = [m for step in moves for m in _step_atoms(step)]
    unknown = {m["hold"] for m in atoms if _kind_of(m) == "hold"} - valid_ordinals
    if unknown:
        raise ValueError(f"引用了不存在的岩点：{sorted(unknown)}")

    # 真实完攀过的人，其解法在共识里权重更高
    from_completer = db.execute(
        select(RouteUserInteraction.completed).where(
            RouteUserInteraction.route_id == route_id,
            RouteUserInteraction.user_id == user_id,
        )
    ).scalar() or False

    scores = scores_from_holds_and_moves(hold_dicts, moves)
    new_sig = _signature(moves)

    def _apply(sol: RouteSolution) -> RouteSolution:
        sol.moves = moves
        sol.move_count = len(moves)
        sol.duration_ms = duration_ms
        sol.from_completer = bool(from_completer)
        _apply_scores(sol, scores)
        db.flush()
        return sol

    slots = _list_user_solutions(
        db, route_id, user_id, limit=MAX_USER_SOLUTION_SLOTS
    )

    # 显式覆盖某一槽
    if replace_solution_id is not None:
        target = next((s for s in slots if s.id == replace_solution_id), None)
        if target is None:
            raise ValueError("要覆盖的解法不存在或不属于你的活跃槽")
        return _apply(target)

    # 与已有槽签名相同 → 更新该槽（去重）
    for sol in slots:
        if _signature(sol.moves or []) == new_sig:
            return _apply(sol)

    if len(slots) >= MAX_USER_SOLUTION_SLOTS:
        raise SolutionSlotsFullError(slots)

    # 新开槽；兼容尚未去掉唯一约束的旧库
    sol = RouteSolution(
        route_id=route_id,
        user_id=user_id,
        moves=moves,
        move_count=len(moves),
        duration_ms=duration_ms,
        from_completer=bool(from_completer),
        feasibility_score=scores["feasibility"] if scores else None,
        stability_score=scores["stability"] if scores else None,
        intensity_score=scores["intensity"] if scores else None,
    )
    try:
        with db.begin_nested():
            db.add(sol)
            db.flush()
        return sol
    except IntegrityError:
        existing = db.execute(
            select(RouteSolution)
            .where(
                RouteSolution.route_id == route_id,
                RouteSolution.user_id == user_id,
            )
            .order_by(RouteSolution.created_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        if existing is None:
            raise
        return _apply(existing)


_LIMB_ORDER = ("LH", "RH", "LF", "RF")


def _kind_of(move: dict) -> str:
    """历史解法没有 kind 字段，一律视作踩岩点。"""
    return move.get("kind") or "hold"


def _is_chord(step: dict) -> bool:
    return isinstance(step.get("simultaneous"), list)


def _is_turn(step: dict) -> bool:
    return step.get("turn") == "around"


def _step_atoms(step: dict) -> list[dict]:
    """一步展开为单肢原子（组合步内按 limb 排序，与签名一致）。"""
    if _is_turn(step):
        return []
    if _is_chord(step):
        atoms = list(step["simultaneous"])
        atoms.sort(
            key=lambda m: _LIMB_ORDER.index(m["limb"])
            if m.get("limb") in _LIMB_ORDER
            else 99
        )
        return atoms
    return [step]


def _move_out(move: dict) -> dict:
    """补齐历史解法缺失的 kind，让前端只需处理一种形状。"""
    kind = _kind_of(move)
    return {
        "limb": move["limb"],
        "kind": kind,
        "hold": move.get("hold") if kind == "hold" else None,
        "x": move.get("x") if kind == "wall" else None,
        "y": move.get("y") if kind == "wall" else None,
    }


def _step_out(step: dict) -> dict:
    if _is_turn(step):
        return {"turn": "around"}
    if _is_chord(step):
        return {"simultaneous": [_move_out(m) for m in _step_atoms(step)]}
    return _move_out(step)


def _contact_key(move: dict) -> list:
    """一步动作在共识里的归并键：墙面点按网格取整，免得差几像素就成了另一条解法。"""
    kind = _kind_of(move)
    if kind == "wall":
        gx, gy = wall_cell(float(move.get("x") or 0.0), float(move.get("y") or 0.0))
        return ["wall", gx, gy]
    if kind == "free":
        return ["free"]
    return ["hold", move.get("hold")]


def _signature(moves: list[dict]) -> str:
    """单肢步保持旧编码；组合步用 ``["+", [...]]`` 包裹，避免与两步扁平序列撞签。"""
    encoded = []
    for step in moves:
        if _is_turn(step):
            encoded.append(["turn"])
            continue
        atoms = [[m["limb"], *_contact_key(m)] for m in _step_atoms(step)]
        if _is_chord(step):
            encoded.append(["+", atoms])
        else:
            encoded.append(atoms[0])
    return json.dumps(encoded, separators=(",", ":"))


def _solution_out(
    sol: RouteSolution,
    author: User,
    *,
    like_count: int = 0,
    dislike_count: int = 0,
    viewer_vote: Optional[str] = None,
    viewer_is_following: Optional[bool] = None,
) -> dict:
    return {
        "id": sol.id,
        "moves": [_step_out(m) for m in (sol.moves or [])],
        "move_count": sol.move_count,
        "duration_ms": sol.duration_ms,
        "from_completer": sol.from_completer,
        "created_at": sol.created_at,
        "author_user_id": author.id,
        "author_username": author.username,
        "author_avatar_url": author.avatar_url,
        "author": UserBrief.model_validate(author),
        "viewer_is_following": viewer_is_following,
        "feasibility_score": sol.feasibility_score,
        "stability_score": sol.stability_score,
        "intensity_score": sol.intensity_score,
        "like_count": like_count,
        "dislike_count": dislike_count,
        "viewer_vote": viewer_vote,
    }


def _following_map(
    db: Session, viewer_id: Optional[UUID], author_ids: list[UUID]
) -> dict[UUID, bool]:
    if viewer_id is None:
        return {}
    out: dict[UUID, bool] = {}
    for uid in set(author_ids):
        if uid == viewer_id:
            continue
        out[uid] = is_following(db, viewer_id, uid)
    return out


def _solution_outs_with_votes(
    db: Session,
    rows: list[_Author],
    viewer_id: Optional[UUID],
) -> list[dict]:
    ids = [sol.id for sol, _ in rows]
    counts = solution_vote_svc.vote_counts(db, ids)
    viewers = (
        solution_vote_svc.viewer_votes(db, ids, viewer_id) if viewer_id else {}
    )
    following = _following_map(db, viewer_id, [u.id for _, u in rows])
    out = []
    for sol, author in rows:
        like_n, dislike_n = counts.get(sol.id, (0, 0))
        out.append(
            _solution_out(
                sol,
                author,
                like_count=like_n,
                dislike_count=dislike_n,
                viewer_vote=viewers.get(sol.id),
                viewer_is_following=following.get(author.id),
            )
        )
    return out


def build_consensus(
    db: Session, route_id: UUID, viewer_id: Optional[UUID]
) -> dict:
    rows = db.execute(
        select(RouteSolution, User)
        .join(User, User.id == RouteSolution.user_id)
        .where(RouteSolution.route_id == route_id)
        .order_by(RouteSolution.created_at.asc())
    ).all()

    if not rows:
        return {
            "solution_count": 0,
            "completer_count": 0,
            "hold_stats": [],
            "wall_stats": [],
            "popular": [],
            "solutions": [],
        }

    hold_dicts = _load_hold_dicts(db, route_id)
    dirty = False
    for sol, _author in rows:
        before = (sol.feasibility_score, sol.stability_score, sol.intensity_score)
        ensure_solution_scores(db, sol, hold_dicts)
        after = (sol.feasibility_score, sol.stability_score, sol.intensity_score)
        if before != after:
            dirty = True
    if dirty:
        db.flush()

    use_count: Counter[int] = Counter()
    hand_count: Counter[int] = Counter()
    foot_count: Counter[int] = Counter()
    first_move: Counter[int] = Counter()
    wall_use: Counter[tuple[int, int]] = Counter()
    wall_hand: Counter[tuple[int, int]] = Counter()
    wall_foot: Counter[tuple[int, int]] = Counter()
    sig_count: Counter[str] = Counter()
    sig_example: dict[str, _Author] = {}
    move_counts: list[int] = []
    completers = 0
    mine: Optional[_Author] = None

    for sol, author in rows:
        moves = sol.moves or []
        move_counts.append(sol.move_count)
        if sol.from_completer:
            completers += 1
        if viewer_id and sol.user_id == viewer_id:
            mine = (sol, author)

        # 同一处在一条解法里被多次踩到只记一次，避免长解法虚增权重
        seen_hold: set[int] = set()
        seen_hand: set[int] = set()
        seen_foot: set[int] = set()
        seen_wall: set[tuple[int, int]] = set()
        seen_wall_hand: set[tuple[int, int]] = set()
        seen_wall_foot: set[tuple[int, int]] = set()
        for step in moves:
            for m in _step_atoms(step):
                kind, limb = _kind_of(m), m["limb"]
                is_hand = limb in _HAND_LIMBS
                if kind == "hold":
                    h = m["hold"]
                    if h not in seen_hold:
                        use_count[h] += 1
                        seen_hold.add(h)
                    if is_hand:
                        if h not in seen_hand:
                            hand_count[h] += 1
                            seen_hand.add(h)
                    elif h not in seen_foot:
                        foot_count[h] += 1
                        seen_foot.add(h)
                elif kind == "wall":
                    cell = wall_cell(float(m.get("x") or 0.0), float(m.get("y") or 0.0))
                    if cell not in seen_wall:
                        wall_use[cell] += 1
                        seen_wall.add(cell)
                    if is_hand:
                        if cell not in seen_wall_hand:
                            wall_hand[cell] += 1
                            seen_wall_hand.add(cell)
                    elif cell not in seen_wall_foot:
                        wall_foot[cell] += 1
                        seen_wall_foot.add(cell)
                # kind == "free"：悬空不占任何位置，只计入步数与解法签名
        # 起手热力只统计踩在岩点上的第一下（组合步内按肢体序展开）
        first_hold = next(
            (
                m
                for step in moves
                for m in _step_atoms(step)
                if _kind_of(m) == "hold"
            ),
            None,
        )
        if first_hold is not None:
            first_move[first_hold["hold"]] += 1

        sig = _signature(moves)
        sig_count[sig] += 1
        sig_example.setdefault(sig, (sol, author))

    total = len(rows)
    move_counts.sort()

    popular_rows = [
        sig_example[sig] for sig, _ in sig_count.most_common(POPULAR_LIMIT)
    ]
    popular = _solution_outs_with_votes(db, popular_rows, viewer_id)

    # 新近优先的可排序列表（前端可按评分重排）
    ranked_rows = sorted(
        rows,
        key=lambda r: r[0].created_at or 0,
        reverse=True,
    )[:SOLUTIONS_SORT_LIMIT]
    solutions = _solution_outs_with_votes(db, ranked_rows, viewer_id)

    result = {
        "solution_count": total,
        "completer_count": completers,
        "move_count_median": move_counts[len(move_counts) // 2],
        "move_count_min": move_counts[0],
        "hold_stats": [
            {
                "ordinal": h,
                "use_count": use_count[h],
                "hand_count": hand_count[h],
                "foot_count": foot_count[h],
                "first_move_count": first_move[h],
            }
            for h in sorted(use_count)
        ],
        "wall_stats": [
            {
                "gx": gx,
                "gy": gy,
                "cx": wall_cell_center(gx, gy)[0],
                "cy": wall_cell_center(gx, gy)[1],
                "use_count": wall_use[(gx, gy)],
                "hand_count": wall_hand[(gx, gy)],
                "foot_count": wall_foot[(gx, gy)],
            }
            for gx, gy in sorted(wall_use)
        ],
        "popular": popular,
        "solutions": solutions,
        "my_solution": None,
        "my_rarity": None,
        "my_verdict": None,
    }

    if mine:
        sol = mine[0]
        result["my_solution"] = _solution_outs_with_votes(db, [mine], viewer_id)[0]
        # 样本太少时稀有度没有意义：第一个解题的人不该被告知「你的解法很独特」
        if total >= MIN_SOLUTIONS_FOR_VERDICT:
            same = sig_count[_signature(sol.moves or [])]
            result["my_rarity"] = round(1.0 - same / total, 3)
            if same == 1:
                result["my_verdict"] = "original"
            elif same >= max(2, total * 0.2):
                result["my_verdict"] = "mainstream"
            else:
                result["my_verdict"] = "variant"

    return result


def list_solutions_for_route(
    db: Session,
    route_id: UUID,
    *,
    page: int = 1,
    page_size: int = 20,
    sort: str = "recent",
    viewer_id: Optional[UUID] = None,
) -> tuple[list[dict], int]:
    """列出某线路的脑攀解法；支持按评分 / 步数 / 时间排序。"""
    if sort not in SOLUTION_SORTS:
        sort = "recent"
    total = int(
        db.execute(
            select(func.count())
            .select_from(RouteSolution)
            .where(RouteSolution.route_id == route_id)
        ).scalar_one()
    )
    if total == 0:
        return [], 0

    # 排序前尽量回填本页附近可能缺分的记录：先取全量 id 排序成本高时，
    # 对缺分记录批量回填一次（题库单题解法量通常不大）。
    missing = db.execute(
        select(RouteSolution).where(
            RouteSolution.route_id == route_id,
            (
                RouteSolution.feasibility_score.is_(None)
                | RouteSolution.stability_score.is_(None)
                | RouteSolution.intensity_score.is_(None)
            ),
        )
    ).scalars().all()
    if missing:
        hold_dicts = _load_hold_dicts(db, route_id)
        for sol in missing:
            ensure_solution_scores(db, sol, hold_dicts)
        db.flush()

    if sort == "feasibility":
        order = (
            RouteSolution.feasibility_score.desc().nulls_last(),
            RouteSolution.created_at.desc(),
        )
    elif sort == "stability":
        order = (
            RouteSolution.stability_score.desc().nulls_last(),
            RouteSolution.created_at.desc(),
        )
    elif sort == "intensity":
        order = (
            RouteSolution.intensity_score.desc().nulls_last(),
            RouteSolution.created_at.desc(),
        )
    elif sort == "intensity_asc":
        order = (
            RouteSolution.intensity_score.asc().nulls_last(),
            RouteSolution.created_at.desc(),
        )
    elif sort == "moves":
        order = (RouteSolution.move_count.asc(), RouteSolution.created_at.desc())
    else:
        order = (RouteSolution.created_at.desc(),)

    offset = (page - 1) * page_size
    rows = db.execute(
        select(RouteSolution, User)
        .join(User, User.id == RouteSolution.user_id)
        .where(RouteSolution.route_id == route_id)
        .order_by(*order)
        .offset(offset)
        .limit(page_size)
    ).all()
    return _solution_outs_with_votes(db, list(rows), viewer_id), total


def daily_puzzle(db: Session, viewer_id: Optional[UUID]) -> Optional[dict]:
    """按 UTC 日期稳定挑一题，作日活钩子。

    刻意不用内置 ``hash()``：字符串 hash 随 ``PYTHONHASHSEED`` 每进程随机，
    多 worker 或重启后同一天会换题。
    """
    import hashlib
    from datetime import datetime, timezone

    day = datetime.now(timezone.utc).date().isoformat()
    hc = _hold_count_subq()
    ids = list(
        db.execute(
            select(Route.id)
            .join(hc, hc.c.route_id == Route.id)
            .where(hc.c.n >= MIN_HOLDS_FOR_PUZZLE)
            .order_by(Route.id)
        ).scalars()
    )
    if not ids:
        return None
    # 稳定伪随机：同一天同一题库快照结果一致
    digest = hashlib.sha256(f"daily:{day}".encode()).digest()
    idx = int.from_bytes(digest[:8], "big") % len(ids)
    return get_puzzle(db, ids[idx], viewer_id)


def contributor_stats(db: Session, user_id: UUID) -> dict:
    """我贡献的题目被人解过多少次（不含自己）。"""
    hc = _hold_count_subq()
    n_puzzles = int(
        db.execute(
            select(func.count())
            .select_from(Route)
            .join(hc, hc.c.route_id == Route.id)
            .where(
                Route.created_by_user_id == user_id,
                hc.c.n >= MIN_HOLDS_FOR_PUZZLE,
            )
        ).scalar_one()
        or 0
    )

    solved_by_others = db.execute(
        select(func.count())
        .select_from(RouteSolution)
        .join(Route, Route.id == RouteSolution.route_id)
        .where(
            Route.created_by_user_id == user_id,
            RouteSolution.user_id != user_id,
        )
    ).scalar_one()

    top = db.execute(
        select(
            Route.id,
            Route.title,
            Route.difficulty,
            Route.image_thumb_url,
            Route.image_url,
            func.count(RouteSolution.id).label("n"),
        )
        .join(RouteSolution, RouteSolution.route_id == Route.id)
        .where(
            Route.created_by_user_id == user_id,
            RouteSolution.user_id != user_id,
        )
        .group_by(Route.id)
        .order_by(func.count(RouteSolution.id).desc())
        .limit(5)
    ).all()

    return {
        "puzzle_count": n_puzzles,
        "solved_by_others_count": int(solved_by_others or 0),
        "top_puzzles": [
            {
                "route_id": rid,
                "title": title,
                "difficulty": difficulty.value if hasattr(difficulty, "value") else str(difficulty),
                "image_thumb_url": thumb or image,
                "solution_count": int(n),
            }
            for rid, title, difficulty, thumb, image, n in top
        ],
    }
