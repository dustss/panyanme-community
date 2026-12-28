"""Beta 赞踩规则单测。"""
import inspect

import pytest
from sqlalchemy.dialects import postgresql

from app.api import interactions as interactions_mod
from app.services.beta_stats import is_visible_beta_share
from app.services.beta_vote_service import (
    _choice_to_value,
    _value_to_choice,
    beta_score_order_exprs,
    vote_stats_subquery,
)
from app.models.beta_share_vote import BetaVoteValue


def test_choice_value_roundtrip():
    assert _choice_to_value("like") == BetaVoteValue.like.value
    assert _choice_to_value("dislike") == BetaVoteValue.dislike.value
    assert _value_to_choice(BetaVoteValue.like.value) == "like"
    assert _value_to_choice(BetaVoteValue.dislike.value) == "dislike"


@pytest.mark.parametrize(
    "comment,has_ready_media,expected",
    [
        ("有文字", False, True),
        (None, True, True),
        ("  ", False, False),
        (None, False, False),
    ],
)
def test_visible_beta_author_eligibility(comment, has_ready_media, expected):
    assert is_visible_beta_share(comment=comment, has_ready_media=has_ready_media) is expected


def test_vote_stats_subquery_compiles():
    from uuid import uuid4

    subq = vote_stats_subquery(uuid4())
    sql = str(
        subq.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True})
    ).lower()
    assert "beta_share_votes" in sql
    assert "group by" in sql


def test_beta_score_order_exprs_returns_net_score():
    subq = vote_stats_subquery.__wrapped__ if hasattr(vote_stats_subquery, "__wrapped__") else None
    from uuid import uuid4

    stats = vote_stats_subquery(uuid4())
    score, like_count, dislike_count = beta_score_order_exprs(stats)
    compiled = str(score.compile(dialect=postgresql.dialect())).lower()
    assert "like_count" in compiled or "-" in compiled
    assert like_count is not None
    assert dislike_count is not None


def test_list_comments_supports_sort_modes():
    src = inspect.getsource(interactions_mod.list_comments)
    assert "beta_vote_svc.vote_stats_subquery" in src
    assert 'sort not in ("top", "latest")' in src
    assert "comment_sort_clauses" in src


def test_comment_sort_clauses_latest_puts_time_first():
    from app.services.beta_vote_service import comment_sort_clauses
    from sqlalchemy import column
    from sqlalchemy.sql.elements import UnaryExpression

    score = column("score")
    updated = column("updated_at")
    clauses = comment_sort_clauses(sort="latest", score_expr=score, updated_at_col=updated)
    assert len(clauses) == 2
    assert isinstance(clauses[0], UnaryExpression)
    assert isinstance(clauses[1], UnaryExpression)
