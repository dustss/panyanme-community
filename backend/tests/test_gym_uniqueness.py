"""岩馆名称与坐标唯一性校验。"""
from decimal import Decimal

from app.services.gym_uniqueness import (
    normalize_gym_coords,
    normalize_gym_name,
)


def test_normalize_gym_name_strips():
    assert normalize_gym_name("  香蕉攀岩  ") == "香蕉攀岩"


def test_normalize_gym_coords_quantizes():
    lat, lon = normalize_gym_coords(
        Decimal("31.2304160000001"),
        Decimal("121.4737019999999"),
    )
    assert lat == Decimal("31.230416")
    assert lon == Decimal("121.473702")
