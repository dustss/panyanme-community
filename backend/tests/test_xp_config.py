from uuid import UUID

from app.xp_config import (
    FRAME_CATALOG,
    LEVEL_GRANTS,
    PREFIX_CATALOG,
    MAX_LEVEL,
    cosmetics_unlocked_between_levels,
    cosmetics_unlocked_through_level,
    extra_daily_gyms_for_level,
    extra_daily_routes_for_level,
    gym_created_daily_dedupe_key,
    level_from_xp,
    route_created_daily_dedupe_key,
    xp_progress_segment,
)


def test_level_from_xp_monotonic():
    assert level_from_xp(0) == 1
    assert level_from_xp(39) == 1
    assert level_from_xp(40) == 2
    assert level_from_xp(10**9) == 20


def test_each_level_grants_two_cosmetics():
    for lv in range(2, MAX_LEVEL + 1):
        row = LEVEL_GRANTS[lv]
        cos = row["cosmetics"]
        assert len(cos) == 2
        assert cos[0].startswith("frame_")
        assert cos[1].startswith("prefix_")
        assert cos[0] in FRAME_CATALOG
        assert cos[1] in PREFIX_CATALOG


def test_cosmetics_through_level_20_count():
    keys = cosmetics_unlocked_through_level(20)
    assert len(keys) == 38
    assert len(set(keys)) == 38


def test_cosmetics_between_levels():
    keys = cosmetics_unlocked_between_levels(2, 5)
    assert len(keys) == 6  # levels 3,4,5 each add 2
    assert "frame_bronze" in keys
    assert "prefix_climber" in keys


def test_quota_bonuses_preserved():
    assert extra_daily_routes_for_level(4) == 0
    assert extra_daily_routes_for_level(5) == 1
    assert extra_daily_routes_for_level(10) == 2
    assert extra_daily_gyms_for_level(14) == 0
    assert extra_daily_gyms_for_level(15) == 1


def test_xp_progress_segment():
    lv, seg, need = xp_progress_segment(40)
    assert lv == 2
    assert seg == 0
    assert need == 60


def test_daily_creation_dedupe_keys_stable_per_day():
    uid = UUID("00000000-0000-0000-0000-000000000001")
    day = "2026-05-20"
    assert gym_created_daily_dedupe_key(uid, day) == gym_created_daily_dedupe_key(uid, day)
    assert gym_created_daily_dedupe_key(uid, day) != gym_created_daily_dedupe_key(
        uid, "2026-05-21"
    )
    assert route_created_daily_dedupe_key(uid, day) != gym_created_daily_dedupe_key(
        uid, day
    )
