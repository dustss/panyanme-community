"""同城出现服务单元测试（无 DB 的纯函数边界）。"""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from app.services.city_presence import CITY_PRESENCE_DAYS, CITY_PRESENCE_LIST_LIMIT


def test_city_presence_constants():
    assert CITY_PRESENCE_DAYS == 7
    assert CITY_PRESENCE_LIST_LIMIT == 48


def test_visibility_window_math():
    now = datetime(2026, 7, 15, 12, 0, tzinfo=timezone.utc)
    cutoff = now - timedelta(days=CITY_PRESENCE_DAYS)
    assert cutoff == datetime(2026, 7, 8, 12, 0, tzinfo=timezone.utc)
    # 占位：确保 UUID 比较稳定用于后续集成测试
    assert uuid4() != uuid4()
