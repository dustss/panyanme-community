"""Beta 列表前端排序比较逻辑（与后端 sort 参数语义一致）。"""
# 与 frontend/src/utils/betaCommentSort.ts 保持相同规则，便于无浏览器环境单测。


def _compare(score_a, time_a, score_b, time_b, sort: str) -> int:
    if sort == "latest":
        if time_b != time_a:
            return 1 if time_b > time_a else -1
        if score_b != score_a:
            return 1 if score_b > score_a else -1
        return 0
    if score_b != score_a:
        return 1 if score_b > score_a else -1
    if time_b != time_a:
        return 1 if time_b > time_a else -1
    return 0


def test_top_sort_prefers_net_votes():
    assert _compare(5, 100, 2, 200, "top") < 0
    assert _compare(2, 200, 5, 100, "top") > 0


def test_top_sort_tiebreaks_by_time():
    assert _compare(3, 100, 3, 200, "top") > 0


def test_latest_sort_prefers_time():
    assert _compare(10, 100, 1, 200, "latest") > 0
    assert _compare(1, 200, 10, 100, "latest") < 0


def test_latest_sort_tiebreaks_by_net_votes():
    assert _compare(5, 100, 2, 100, "latest") < 0
