"""用户公开主页统计测试。"""

from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

from app.services.user_profile_stats import _aggregate_completion_days

SHANGHAI = ZoneInfo("Asia/Shanghai")


def test_aggregate_completion_days_groups_by_shanghai_date():
    from_date = date(2026, 6, 1)
    to_date = date(2026, 6, 3)
    events = [
        datetime(2026, 5, 31, 16, 0, tzinfo=timezone.utc),  # 上海 6/1 00:00
        datetime(2026, 6, 3, 14, 0, tzinfo=timezone.utc),  # 上海 6/3 22:00
        datetime(2026, 6, 3, 15, 0, tzinfo=timezone.utc),  # 上海 6/3 23:00
    ]
    days, total = _aggregate_completion_days(events, from_date=from_date, to_date=to_date)
    assert total == 3
    assert len(days) == 3
    assert days[0].count == 1
    assert days[1].count == 0
    assert days[2].count == 2
