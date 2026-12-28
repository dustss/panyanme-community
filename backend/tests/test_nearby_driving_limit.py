"""附近岩馆驾车算路：仅对直线距离最近的前 N 家岩馆批量算路。"""

from decimal import Decimal
from unittest.mock import MagicMock, patch

from app.baidu_driving import DrivingRouteLeg
from app.checkin_config import NEARBY_DRIVING_MAX_GYMS
from app.services.checkin import list_nearby_gyms_by_driving


def _make_gym_pair(index: int) -> tuple[MagicMock, float]:
    gym = MagicMock()
    gym.id = f"gym-{index}"
    gym.latitude = Decimal(f"31.{300 + index:03d}")
    gym.longitude = Decimal(f"121.{470 + index:03d}")
    gym.name = f"馆{index}"
    return gym, float(index * 1000)


def test_list_nearby_gyms_by_driving_only_routes_closest_five():
    pairs = [_make_gym_pair(i) for i in range(10)]
    captured_dest_counts: list[int] = []

    def fake_fetch(_olat, _olon, dests):
        captured_dest_counts.append(len(dests))
        return [
            DrivingRouteLeg(
                duration_s=600,
                duration_text="10分钟",
                distance_m=5000,
                distance_text="5公里",
            )
            for _ in dests
        ]

    with patch("app.services.checkin.list_nearby_gyms", return_value=pairs):
        with patch("app.services.checkin.user_coords_to_bd09", return_value=(31.23, 121.47)):
            with patch(
                "app.services.nearby_driving_cache.get_cached_nearby_driving_rows",
                return_value=None,
            ):
                with patch(
                    "app.services.nearby_driving_cache.begin_nearby_driving_inflight",
                    return_value=(True, MagicMock()),
                ):
                    with patch("app.services.nearby_driving_cache.set_cached_nearby_driving_rows"):
                        with patch("app.services.nearby_driving_cache.clear_nearby_driving_inflight"):
                            with patch(
                                "app.services.checkin.fetch_driving_legs_batched",
                                side_effect=fake_fetch,
                            ):
                                rows, driving_ok = list_nearby_gyms_by_driving(
                                    MagicMock(),
                                    latitude=31.23,
                                    longitude=121.47,
                                )

    assert driving_ok is True
    assert captured_dest_counts == [NEARBY_DRIVING_MAX_GYMS]
    assert len(rows) == NEARBY_DRIVING_MAX_GYMS
    assert rows[0].gym.id == "gym-0"
