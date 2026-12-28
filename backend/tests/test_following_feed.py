"""关注动态查询组合。"""

from uuid import uuid4

from sqlalchemy.dialects import postgresql

from app.services.following_feed import (
    _following_feed_page_query,
    _following_feed_source_query,
)


def _compiled(statement):
    compiled = statement.compile(dialect=postgresql.dialect())
    sql = " ".join(str(compiled).split())
    return sql, compiled.params


def test_following_feed_source_query_only_user_events():
    query = _following_feed_source_query(following_ids=[uuid4()])

    assert query is not None
    sql, _params = _compiled(query)

    assert "user_activity_events" in sql
    assert "user_activity_events.user_id IN" in sql
    assert "routes" not in sql
    assert "user_gym_favorites" not in sql


def test_following_feed_source_query_empty_without_following():
    assert _following_feed_source_query(following_ids=[]) is None


def test_following_feed_page_query_uses_requested_deep_offset():
    source_query = _following_feed_source_query(following_ids=[uuid4()])

    assert source_query is not None

    combined = source_query.subquery("following_feed")
    sql, params = _compiled(
        _following_feed_page_query(combined, offset=420, page_size=20)
    )

    assert "ORDER BY following_feed.occurred_at DESC" in sql
    assert 420 in params.values()
    assert 20 in params.values()
