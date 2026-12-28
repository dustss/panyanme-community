"""岩馆打卡工具函数。"""
from uuid import UUID

import pytest

from app.geo_distance import haversine_distance_m, parse_gym_coordinates
from app.xp_config import gym_check_in_daily_dedupe_key, gym_check_in_onsite_bonus_dedupe_key


def test_haversine_zero_distance():
    assert haversine_distance_m(31.2, 121.5, 31.2, 121.5) == pytest.approx(0, abs=1)


def test_haversine_short_range_under_500m():
    # 约 111m 纬度差
    d = haversine_distance_m(31.23, 121.47, 31.231, 121.47)
    assert d < 500


def test_parse_gym_coordinates():
    assert parse_gym_coordinates("31.23", "121.47") == (31.23, 121.47)
    assert parse_gym_coordinates(None, "121.47") is None


def test_check_in_dedupe_key():
    uid = UUID("00000000-0000-0000-0000-000000000001")
    gid = UUID("00000000-0000-0000-0000-000000000002")
    assert gym_check_in_daily_dedupe_key(uid, gid, "2026-05-18") == (
        "gym_check_in:00000000-0000-0000-0000-000000000001:"
        "00000000-0000-0000-0000-000000000002:2026-05-18"
    )


def test_check_in_onsite_bonus_dedupe_key():
    uid = UUID("00000000-0000-0000-0000-000000000001")
    gid = UUID("00000000-0000-0000-0000-000000000002")
    assert gym_check_in_onsite_bonus_dedupe_key(uid, gid, "2026-05-18") == (
        "gym_check_in_onsite:00000000-0000-0000-0000-000000000001:"
        "00000000-0000-0000-0000-000000000002:2026-05-18"
    )
