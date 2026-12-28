from uuid import uuid4

from app.models import Difficulty
from app.seo_utils import (
    city_from_slug,
    city_path,
    difficulty_path,
    parse_difficulty_slug,
    parse_uuid_prefix,
    slugify_segment,
)


def test_slugify_segment_keeps_cjk_and_normalizes_symbols():
    assert slugify_segment("上海 V8+ 线路!") == "上海-v8-plus-线路"


def test_city_from_slug_matches_generated_slug():
    cities = ["上海", "苏州", "北京"]
    assert city_from_slug(cities, "上海") == "上海"
    assert city_from_slug(cities, "su-zhou") is None
    assert city_from_slug(cities, "北京") == "北京"


def test_difficulty_slug_roundtrip():
    assert difficulty_path(Difficulty.V3) == "/difficulty/v3"
    assert parse_difficulty_slug("v8-plus") == Difficulty.V8_PLUS


def test_parse_uuid_prefix_accepts_slug_suffix():
    uid = uuid4()
    assert parse_uuid_prefix(f"{uid}-test-title") == uid
    assert parse_uuid_prefix(str(uid)) == uid


def test_city_path_uses_stable_slug():
    assert city_path("上海") == "/city/%E4%B8%8A%E6%B5%B7"
