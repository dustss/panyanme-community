"""Beta 条数统计规则：文字或 ready 媒体任一非空即计为一条 Beta。"""
import inspect
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from sqlalchemy.dialects import postgresql

from app.api import routes as routes_mod
from app.services.beta_stats import (
    interaction_has_visible_beta,
    is_visible_beta_share,
)


@pytest.mark.parametrize(
    "comment,has_ready_media,expected",
    [
        ("起步脚法", False, True),
        ("  ", False, False),
        (None, False, False),
        ("", False, False),
        (None, True, True),
        ("", True, True),
        ("  ", True, True),
        ("配图说明", True, True),
    ],
)
def test_is_visible_beta_share(comment, has_ready_media, expected):
    assert (
        is_visible_beta_share(comment=comment, has_ready_media=has_ready_media)
        is expected
    )


def test_interaction_has_visible_beta_sql_references_media_table():
    sql = str(
        interaction_has_visible_beta().compile(
            dialect=postgresql.dialect(),
            compile_kwargs={"literal_binds": True},
        )
    ).lower()
    assert "beta_media_assets" in sql
    assert "ready" in sql


def test_list_items_count_posts_including_media_only(monkeypatch):
    """A route can have several posts by one author even without any text."""
    db = MagicMock()
    first, second = uuid4(), uuid4()
    result = db.execute.return_value
    result.scalars.return_value.unique.return_value.all.return_value = [
        routes_mod.Route(id=second), routes_mod.Route(id=first),
    ]
    result.all.side_effect = [[], [(first, 2)]]
    monkeypatch.setattr(routes_mod, "hold_counts_for_routes", lambda *_: {})
    monkeypatch.setattr(
        routes_mod, "_to_list_item",
        lambda route, likes, count, *args, **kwargs: (route.id, count),
    )
    assert routes_mod._list_items_for_route_ids(db, [first, second], viewer=None) == [
        (first, 2), (second, 0)
    ]
    query = db.execute.call_args_list[-1].args[0]
    sql = str(query.compile(dialect=postgresql.dialect())).lower()
    assert "route_beta_posts" in sql and "count(" in sql
    assert "body_text" not in sql


def test_query_routes_page_heat_sort_counts_media_as_beta():
    src = inspect.getsource(routes_mod._query_routes_page)
    assert src.count("interaction_has_visible_beta()") >= 1
    assert "func.trim(RouteUserInteraction.comment)" not in src
