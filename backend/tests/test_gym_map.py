"""岩馆地图视野 bbox 校验。"""
import pytest

from app.services.gym_map import (
    MAP_BBOX_MAX_SPAN_DEG,
    MAP_MAX_LIMIT,
    clamp_map_limit,
    validate_map_bbox,
)


def test_validate_map_bbox_ok():
    validate_map_bbox(sw_lat=30.0, sw_lon=120.0, ne_lat=31.0, ne_lon=121.0)


def test_validate_map_bbox_sw_gt_ne_lat():
    with pytest.raises(ValueError, match="sw_lat"):
        validate_map_bbox(sw_lat=32.0, sw_lon=120.0, ne_lat=31.0, ne_lon=121.0)


def test_validate_map_bbox_sw_gt_ne_lon():
    with pytest.raises(ValueError, match="sw_lon"):
        validate_map_bbox(sw_lat=30.0, sw_lon=122.0, ne_lat=31.0, ne_lon=121.0)


def test_validate_map_bbox_lat_span_too_wide():
    with pytest.raises(ValueError, match="纬度跨度"):
        validate_map_bbox(
            sw_lat=20.0,
            sw_lon=110.0,
            ne_lat=20.0 + MAP_BBOX_MAX_SPAN_DEG + 0.1,
            ne_lon=111.0,
        )


def test_validate_map_bbox_lon_span_too_wide():
    with pytest.raises(ValueError, match="经度跨度"):
        validate_map_bbox(
            sw_lat=30.0,
            sw_lon=100.0,
            ne_lat=31.0,
            ne_lon=100.0 + MAP_BBOX_MAX_SPAN_DEG + 0.1,
        )


def test_clamp_map_limit():
    assert clamp_map_limit(0) == 1
    assert clamp_map_limit(500) == 500
    assert clamp_map_limit(9999) == MAP_MAX_LIMIT
