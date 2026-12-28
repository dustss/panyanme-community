"""回归：_query_routes_page 内所有 _apply_filters 调用须传 is_beginner_friendly。"""
import inspect

from app.api import routes as routes_mod


def test_query_routes_page_passes_beginner_filter_to_all_apply_filters():
    src = inspect.getsource(routes_mod._query_routes_page)
    assert src.count("is_beginner_friendly=is_beginner_friendly") == 3
