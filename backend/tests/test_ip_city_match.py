"""IP 默认城市匹配（苏州/上海等长三角误判）。"""
import pytest
from unittest.mock import MagicMock

from app.gym_city_province import (
    city_matches_province,
    normalize_province_hint,
)
from app.ip_city_match import match_city_from_geo
from app.ip_geo_lookup import _parse_ip2region_line, parse_baidu_ip_location_payload


def test_normalize_province_jiangsu():
    assert normalize_province_hint("Jiangsu") == "江苏省"
    assert normalize_province_hint("江苏省") == "江苏省"


def test_city_matches_province_blocks_shanghai_in_jiangsu():
    assert city_matches_province("上海", "江苏省") is False
    assert city_matches_province("苏州", "江苏省") is True


def test_parse_baidu_ip_location_suzhou():
    payload = {
        "status": 0,
        "content": {
            "address_detail": {"province": "江苏省", "city": "苏州市"},
            "point": {"x": "120.585316", "y": "31.298979"},
        },
    }
    r = parse_baidu_ip_location_payload(payload)
    assert r is not None
    assert r.estimated_city == "苏州"
    assert r.region == "江苏省"
    assert r.source == "baidu"
    assert r.latitude == pytest.approx(31.298979)
    assert r.longitude == pytest.approx(120.585316)


def test_parse_ip2region_suzhou():
    r = _parse_ip2region_line("中国|江苏省|苏州市|电信|CN")
    assert r.estimated_city == "苏州"
    assert r.region == "江苏省"


def _mock_db_with_shanghai_suzhou_gyms():
    db = MagicMock()
    call_n = {"n": 0}

    def execute(_stmt):
        call_n["n"] += 1
        m = MagicMock()
        if call_n["n"] == 1:
            m.all.return_value = [("上海",), ("苏州",)]
        else:
            m.all.return_value = [
                ("上海", 31.23, 121.47),
                ("苏州", 31.30, 120.62),
            ]
        return m

    db.execute.side_effect = execute
    return db


def test_region_jiangsu_ignores_shanghai_city_name():
    db = _mock_db_with_shanghai_suzhou_gyms()
    city, matched = match_city_from_geo(
        db,
        estimated_city="上海",
        region="江苏省",
        latitude=31.305,
        longitude=120.62,
    )
    assert city == "苏州"
    assert matched == "nearest_coordinates"


def test_coords_near_suzhou_when_api_says_shanghai():
    """API 城市名写上海、省份也写上海，但坐标在苏州时仍应选苏州。"""
    db = _mock_db_with_shanghai_suzhou_gyms()
    city, matched = match_city_from_geo(
        db,
        estimated_city="上海",
        region="上海市",
        latitude=31.305,
        longitude=120.62,
    )
    assert city == "苏州"
    assert matched == "nearest_coordinates"
