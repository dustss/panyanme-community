"""脑攀解法赞踩。"""
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.models.beta_share_vote import BetaVoteValue
from app.models.route_solution import RouteSolution
from app.models.route_solution_vote import RouteSolutionVote
from app.services import brain_solution_vote as vote_svc


def _sol(*, owner_id=None, route_id=None, sol_id=None) -> RouteSolution:
    return RouteSolution(
        id=sol_id or uuid4(),
        route_id=route_id or uuid4(),
        user_id=owner_id or uuid4(),
        moves=[{"limb": "LH", "kind": "hold", "hold": 1}],
        move_count=1,
        from_completer=False,
    )


def test_cannot_vote_own_solution():
    db = MagicMock()
    owner = uuid4()
    sol = _sol(owner_id=owner)
    db.get.return_value = sol

    with pytest.raises(HTTPException) as exc:
        vote_svc.upsert_solution_vote(
            db,
            route_id=sol.route_id,
            solution_id=sol.id,
            voter_user_id=owner,
            vote="like",
        )
    assert exc.value.status_code == 400


def test_vote_missing_solution_404():
    db = MagicMock()
    db.get.return_value = None
    with pytest.raises(HTTPException) as exc:
        vote_svc.upsert_solution_vote(
            db,
            route_id=uuid4(),
            solution_id=uuid4(),
            voter_user_id=uuid4(),
            vote="like",
        )
    assert exc.value.status_code == 404


def test_vote_wrong_route_404():
    db = MagicMock()
    sol = _sol()
    db.get.return_value = sol
    with pytest.raises(HTTPException) as exc:
        vote_svc.upsert_solution_vote(
            db,
            route_id=uuid4(),
            solution_id=sol.id,
            voter_user_id=uuid4(),
            vote="like",
        )
    assert exc.value.status_code == 404


def test_upsert_like_then_cancel():
    db = MagicMock()
    sol = _sol()
    voter = uuid4()
    # first call: get solution; second: get vote row None; then counts/viewer
    vote_row = None

    def get_side(model, key):
        nonlocal vote_row
        if model is RouteSolution:
            return sol
        if model is RouteSolutionVote:
            return vote_row
        return None

    db.get.side_effect = get_side

    # After add, simulate counts via execute for vote_counts / viewer_votes
    def execute_side(stmt):
        result = MagicMock()
        # vote_counts returns rows of (id, likes, dislikes)
        # viewer_votes returns (id, vote)
        # We branch loosely: if like was set, return counts
        if vote_row is not None:
            result.all.return_value = [
                (sol.id, 1, 0)
                if vote_row.vote == BetaVoteValue.like.value
                else (sol.id, 0, 1)
            ]
            # for viewer_votes the same .all is used; return tuple of 2 for viewer path
            # Actually both use .all() — first call vote_counts expects 3-tuples,
            # second viewer_votes expects 2-tuples. Use call count.
        else:
            result.all.return_value = []
        return result

    call_n = {"n": 0}

    def execute_smart(stmt):
        call_n["n"] += 1
        result = MagicMock()
        if vote_row is None:
            result.all.return_value = []
        elif call_n["n"] % 2 == 1:
            # vote_counts
            likes = 1 if vote_row.vote == BetaVoteValue.like.value else 0
            dislikes = 1 - likes
            result.all.return_value = [(sol.id, likes, dislikes)]
        else:
            result.all.return_value = [(sol.id, vote_row.vote)]
        return result

    db.execute.side_effect = execute_smart

    def add_side(obj):
        nonlocal vote_row
        vote_row = obj

    db.add.side_effect = add_side

    like_n, dislike_n, viewer = vote_svc.upsert_solution_vote(
        db,
        route_id=sol.route_id,
        solution_id=sol.id,
        voter_user_id=voter,
        vote="like",
    )
    assert like_n == 1 and dislike_n == 0 and viewer == "like"
    assert vote_row is not None
    assert vote_row.vote == BetaVoteValue.like.value

    # cancel
    call_n["n"] = 0

    def delete_side(obj):
        nonlocal vote_row
        vote_row = None

    db.delete.side_effect = delete_side
    like_n, dislike_n, viewer = vote_svc.upsert_solution_vote(
        db,
        route_id=sol.route_id,
        solution_id=sol.id,
        voter_user_id=voter,
        vote=None,
    )
    assert like_n == 0 and dislike_n == 0 and viewer is None
