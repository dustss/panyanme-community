"""脑攀动作契约与交卷边界回归测试。"""
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from app.deps import get_current_user
from app.models import RouteSolution
from app.schemas.brain_climbing import SolutionSubmit
from app.services import brain_climbing_service as svc


def test_solution_accepts_single_move():
    payload = SolutionSubmit(
        moves=[{"limb": "LH", "kind": "hold", "hold": 1}]
    )
    assert len(payload.moves) == 1


def test_solution_rejects_empty_moves():
    with pytest.raises(ValidationError):
        SolutionSubmit(moves=[])


def test_solution_accepts_simultaneous_move():
    payload = SolutionSubmit(
        moves=[
            {
                "simultaneous": [
                    {"limb": "LH", "kind": "hold", "hold": 1},
                    {"limb": "RF", "kind": "wall", "x": 0.6, "y": 0.7},
                ]
            }
        ]
    )
    assert len(payload.moves[0].simultaneous) == 2


def test_solution_accepts_turn_between_moves():
    payload = SolutionSubmit(
        moves=[
            {"limb": "LH", "kind": "hold", "hold": 1},
            {"turn": "around"},
            {"limb": "RH", "kind": "hold", "hold": 2},
        ]
    )
    assert payload.moves[1].turn == "around"


def test_turn_does_not_reset_limb_contact_validation():
    with pytest.raises(ValidationError, match="不能重复记录"):
        SolutionSubmit(
            moves=[
                {"limb": "LH", "kind": "hold", "hold": 1},
                {"turn": "around"},
                {"limb": "LH", "kind": "hold", "hold": 1},
            ]
        )


def test_turn_round_trips_and_changes_solution_signature():
    with_turn = [
        {"limb": "LH", "kind": "hold", "hold": 1},
        {"turn": "around"},
    ]
    without_turn = [{"limb": "LH", "kind": "hold", "hold": 1}]

    assert svc._step_out({"turn": "around"}) == {"turn": "around"}
    assert svc._signature(with_turn) != svc._signature(without_turn)


def test_simultaneous_move_rejects_duplicate_limb():
    with pytest.raises(ValidationError, match="肢体不能重复"):
        SolutionSubmit(
            moves=[
                {
                    "simultaneous": [
                        {"limb": "LH", "kind": "hold", "hold": 1},
                        {"limb": "LH", "kind": "hold", "hold": 2},
                    ]
                }
            ]
        )


def test_solution_rejects_immediate_same_hold():
    with pytest.raises(ValidationError, match="不能重复记录"):
        SolutionSubmit(
            moves=[
                {"limb": "LH", "kind": "hold", "hold": 1},
                {"limb": "LH", "kind": "hold", "hold": 1},
            ]
        )


def test_solution_rejects_same_hold_after_other_limb_moves():
    with pytest.raises(ValidationError, match="不能重复记录"):
        SolutionSubmit(
            moves=[
                {"limb": "LH", "kind": "hold", "hold": 1},
                {"limb": "RF", "kind": "hold", "hold": 2},
                {"limb": "LH", "kind": "hold", "hold": 1},
            ]
        )


def test_solution_rejects_wall_points_in_same_grid_cell():
    with pytest.raises(ValidationError, match="不能重复记录"):
        SolutionSubmit(
            moves=[
                {"limb": "LF", "kind": "wall", "x": 0.101, "y": 0.201},
                {"limb": "LF", "kind": "wall", "x": 0.149, "y": 0.209},
            ]
        )


def test_solution_accepts_wall_points_in_different_grid_cells():
    payload = SolutionSubmit(
        moves=[
            {"limb": "LF", "kind": "wall", "x": 0.101, "y": 0.201},
            {"limb": "LF", "kind": "wall", "x": 0.151, "y": 0.201},
        ]
    )
    assert len(payload.moves) == 2


def test_solution_accepts_legacy_move_without_kind():
    payload = SolutionSubmit(moves=[{"limb": "RH", "hold": 3}])
    assert payload.moves[0].kind == "hold"


def test_solution_rejects_malformed_union_payload():
    with pytest.raises(ValidationError):
        SolutionSubmit(
            moves=[
                {
                    "simultaneous": [{"limb": "LH", "kind": "hold", "hold": 1}],
                    "limb": "RH",
                    "kind": "hold",
                    "hold": 2,
                }
            ]
        )


def test_solution_enforces_maximum_moves():
    valid = [{"limb": "LH", "kind": "hold", "hold": i + 1} for i in range(120)]
    assert len(SolutionSubmit(moves=valid).moves) == 120
    with pytest.raises(ValidationError):
        SolutionSubmit(moves=[*valid, {"limb": "RH", "kind": "free"}])


def test_guest_dependency_returns_401():
    with pytest.raises(HTTPException) as exc:
        get_current_user(None)
    assert exc.value.status_code == 401


def _holds_result(n: int = 3) -> MagicMock:
    result = MagicMock()
    # (ordinal, cx, cy) — 纵向拉开一点，方便评分几何换算
    result.all.return_value = [
        (i + 1, 0.4 + i * 0.04, 0.85 - i * 0.12) for i in range(n)
    ]
    return result


def _submit_db() -> MagicMock:
    db = MagicMock()
    completion = MagicMock()
    completion.scalar.return_value = False
    db.execute.side_effect = [
        _holds_result(),
        completion,
        _holds_result(),
        completion,
    ]
    return db


def test_submit_rejects_route_with_too_few_holds():
    db = MagicMock()
    db.execute.return_value = _holds_result(2)

    with pytest.raises(ValueError, match="岩点数据不足"):
        svc.submit_solution(
            db,
            route_id=uuid4(),
            user_id=uuid4(),
            moves=[{"limb": "LH", "kind": "hold", "hold": 1}],
            duration_ms=None,
        )


def test_same_signature_updates_existing_slot():
    """相同动作序列再交卷应更新原槽，不新开。"""
    db = MagicMock()
    completion = MagicMock()
    completion.scalar.return_value = False
    existing = RouteSolution(
        route_id=uuid4(),
        user_id=uuid4(),
        moves=[{"limb": "LH", "kind": "hold", "hold": 1}],
        move_count=1,
        duration_ms=500,
        from_completer=False,
    )
    existing.id = uuid4()
    slots_result = MagicMock()
    slots_result.scalars.return_value.all.return_value = [existing]
    db.execute.side_effect = [_holds_result(), completion, slots_result]
    moves = [{"limb": "LH", "kind": "hold", "hold": 1}]

    result = svc.submit_solution(
        db,
        route_id=existing.route_id,
        user_id=existing.user_id,
        moves=moves,
        duration_ms=1000,
    )

    assert result is existing
    assert existing.duration_ms == 1000
    assert db.add.call_count == 0


def test_different_moves_open_new_slot_when_under_cap():
    db = MagicMock()
    completion = MagicMock()
    completion.scalar.return_value = False
    existing = RouteSolution(
        route_id=uuid4(),
        user_id=uuid4(),
        moves=[{"limb": "LH", "kind": "hold", "hold": 1}],
        move_count=1,
        duration_ms=500,
        from_completer=False,
    )
    existing.id = uuid4()
    slots_result = MagicMock()
    slots_result.scalars.return_value.all.return_value = [existing]
    db.execute.side_effect = [_holds_result(), completion, slots_result]
    nested = MagicMock()
    db.begin_nested.return_value = nested
    nested.__enter__ = MagicMock(return_value=None)
    nested.__exit__ = MagicMock(return_value=None)

    result = svc.submit_solution(
        db,
        route_id=existing.route_id,
        user_id=existing.user_id,
        moves=[{"limb": "RH", "kind": "hold", "hold": 2}],
        duration_ms=1000,
    )

    assert result is not existing
    assert db.add.call_count == 1


def test_slots_full_requires_replace_id():
    db = MagicMock()
    completion = MagicMock()
    completion.scalar.return_value = False
    route_id = uuid4()
    user_id = uuid4()
    slots = []
    for i in range(3):
        sol = RouteSolution(
            route_id=route_id,
            user_id=user_id,
            moves=[{"limb": "LH", "kind": "hold", "hold": i + 1}],
            move_count=1,
            duration_ms=None,
            from_completer=False,
        )
        sol.id = uuid4()
        slots.append(sol)
    slots_result = MagicMock()
    slots_result.scalars.return_value.all.return_value = slots
    db.execute.side_effect = [_holds_result(), completion, slots_result]

    with pytest.raises(svc.SolutionSlotsFullError):
        svc.submit_solution(
            db,
            route_id=route_id,
            user_id=user_id,
            moves=[{"limb": "RF", "kind": "hold", "hold": 3}],
            duration_ms=None,
        )


def test_replace_solution_id_overwrites_slot():
    db = MagicMock()
    completion = MagicMock()
    completion.scalar.return_value = False
    route_id = uuid4()
    user_id = uuid4()
    slots = []
    for i in range(3):
        sol = RouteSolution(
            route_id=route_id,
            user_id=user_id,
            moves=[{"limb": "LH", "kind": "hold", "hold": i + 1}],
            move_count=1,
            duration_ms=None,
            from_completer=False,
        )
        sol.id = uuid4()
        slots.append(sol)
    slots_result = MagicMock()
    slots_result.scalars.return_value.all.return_value = slots
    db.execute.side_effect = [_holds_result(), completion, slots_result]
    new_moves = [{"limb": "RF", "kind": "hold", "hold": 3}]

    result = svc.submit_solution(
        db,
        route_id=route_id,
        user_id=user_id,
        moves=new_moves,
        duration_ms=900,
        replace_solution_id=slots[1].id,
    )

    assert result is slots[1]
    assert slots[1].moves == new_moves
    assert slots[1].duration_ms == 900


def test_submit_overwrites_on_legacy_unique_constraint():
    db = MagicMock()
    completion = MagicMock()
    completion.scalar.return_value = False
    existing = RouteSolution(
        route_id=uuid4(),
        user_id=uuid4(),
        moves=[{"limb": "LH", "kind": "hold", "hold": 1}],
        move_count=1,
        duration_ms=None,
        from_completer=False,
    )
    existing.id = uuid4()
    empty_slots = MagicMock()
    empty_slots.scalars.return_value.all.return_value = []
    existing_result = MagicMock()
    existing_result.scalar_one_or_none.return_value = existing
    db.execute.side_effect = [_holds_result(), completion, empty_slots, existing_result]
    nested = MagicMock()
    db.begin_nested.return_value = nested
    nested.__enter__ = MagicMock(return_value=None)
    nested.__exit__ = MagicMock(return_value=None)
    db.flush.side_effect = [
        IntegrityError("insert", {}, Exception("legacy unique constraint")),
        None,
    ]
    moves = [{"limb": "RH", "kind": "hold", "hold": 2}]

    result = svc.submit_solution(
        db,
        route_id=existing.route_id,
        user_id=existing.user_id,
        moves=moves,
        duration_ms=2500,
    )

    assert result is existing
    assert existing.moves == moves
    assert existing.duration_ms == 2500
    assert existing.feasibility_score is not None
    assert existing.stability_score is not None
    assert existing.intensity_score is not None
    assert db.flush.call_count == 2


def test_evaluate_overreach_scores_harder_than_compact():
    from app.services.brain_solution_eval import evaluate_brain_solution

    holds = [
        {"ordinal": 1, "cx": 0.42, "cy": 0.82},
        {"ordinal": 2, "cx": 0.58, "cy": 0.82},
        {"ordinal": 3, "cx": 0.40, "cy": 0.55},
        {"ordinal": 4, "cx": 0.60, "cy": 0.55},
        {"ordinal": 5, "cx": 0.45, "cy": 0.35},
        {"ordinal": 6, "cx": 0.55, "cy": 0.22},
    ]
    compact = [
        {"limb": "LF", "kind": "hold", "hold": 1},
        {"limb": "RF", "kind": "hold", "hold": 2},
        {"limb": "LH", "kind": "hold", "hold": 3},
        {"limb": "RH", "kind": "hold", "hold": 4},
        {"limb": "LF", "kind": "hold", "hold": 3},
        {"limb": "RF", "kind": "hold", "hold": 4},
        {"limb": "LH", "kind": "hold", "hold": 5},
        {"limb": "RH", "kind": "hold", "hold": 6},
    ]
    overreach = [
        {"limb": "LF", "kind": "hold", "hold": 1},
        {"limb": "RF", "kind": "hold", "hold": 2},
        {"limb": "LH", "kind": "hold", "hold": 6},
    ]
    a = evaluate_brain_solution(compact, holds)
    b = evaluate_brain_solution(overreach, holds)
    assert a and b
    assert a["feasibility"] > b["feasibility"] + 10
