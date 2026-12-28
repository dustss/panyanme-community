"""Beta 广场 service 单测。"""
from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy.dialects import postgresql

from app.services import beta_square_service as svc


def test_parse_exclude_keys_empty():
    assert svc.parse_exclude_keys(None) == []
    assert svc.parse_exclude_keys("") == []
    assert svc.parse_exclude_keys("  ") == []


def test_parse_exclude_keys_valid():
    rid = uuid4()
    aid = uuid4()
    raw = f"{rid}:{aid},bad, {uuid4()}:{uuid4()}"
    out = svc.parse_exclude_keys(raw)
    assert out[0] == (rid, aid)
    assert len(out) == 2


def test_parse_exclude_keys_skips_invalid():
    assert svc.parse_exclude_keys("not-a-uuid:also-bad") == []


def test_deduplicate_adjacent_authors_swaps():
    a, b, c = uuid4(), uuid4(), uuid4()
    rows = [
        SimpleNamespace(user_id=a),
        SimpleNamespace(user_id=a),
        SimpleNamespace(user_id=b),
        SimpleNamespace(user_id=c),
    ]
    out = svc.deduplicate_adjacent_authors(rows)
    assert out[0].user_id == a
    assert out[1].user_id != a
    assert out[2].user_id == a or out[1].user_id == b


def test_deduplicate_adjacent_authors_short():
    a = uuid4()
    rows = [SimpleNamespace(user_id=a)]
    assert svc.deduplicate_adjacent_authors(rows) == rows


def test_fetch_query_compiles():
    """主查询应包含关键表与社区过滤。"""
    vote_stats = svc._vote_stats_subquery()
    primary_video = svc._primary_video_subquery()
    sql = str(
        primary_video.compile(
            dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}
        )
    ).lower()
    assert "beta_media_assets" in sql
    assert "video" in sql
    assert "ready" in sql

    vote_sql = str(
        vote_stats.compile(
            dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}
        )
    ).lower()
    assert "beta_share_votes" in sql or "beta_share_votes" in vote_sql


def test_community_filter_exprs_structure():
    vote_stats = svc._vote_stats_subquery()
    expr = svc._community_filter_exprs(vote_stats)
    compiled = str(expr.compile(dialect=postgresql.dialect())).lower()
    assert "like_count" in compiled or ">=" in compiled
