"""用户坐标与 BD09 对齐。"""
from unittest.mock import patch

from app.geo_coords import user_coords_to_bd09


def test_user_coords_to_bd09ll_skips_geoconv():
    with patch("app.geo_coords.wgs84_to_bd09ll") as mock_geoconv:
        result = user_coords_to_bd09(31.23, 121.47, "bd09ll")
    assert result == (31.23, 121.47)
    mock_geoconv.assert_not_called()


def test_user_coords_wgs84_calls_geoconv():
    with patch("app.geo_coords.wgs84_to_bd09ll", return_value=(31.24, 121.48)) as mock_geoconv:
        result = user_coords_to_bd09(31.23, 121.47, "wgs84")
    assert result == (31.24, 121.48)
    mock_geoconv.assert_called_once_with(31.23, 121.47)
