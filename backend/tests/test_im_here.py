"""「我在这儿」时段与距离判定。"""

from datetime import datetime
from zoneinfo import ZoneInfo

from app.services.checkin import is_within_im_here_range
from app.services.climbing_plan import infer_current_time_slot

SHANGHAI = ZoneInfo("Asia/Shanghai")


def test_is_within_im_here_range_by_distance():
    assert is_within_im_here_range(distance_m=999, driving_duration_s=None)
    assert not is_within_im_here_range(distance_m=1001, driving_duration_s=None)


def test_is_within_im_here_range_by_driving():
    assert is_within_im_here_range(distance_m=5000, driving_duration_s=300)
    assert not is_within_im_here_range(distance_m=5000, driving_duration_s=301)


def test_infer_current_time_slot_afternoon():
    when = datetime(2026, 6, 3, 14, 30, tzinfo=SHANGHAI)
    assert infer_current_time_slot(now=when) == "slot_1300_1530"


def test_infer_current_time_slot_evening():
    when = datetime(2026, 6, 3, 19, 0, tzinfo=SHANGHAI)
    assert infer_current_time_slot(now=when) == "slot_1801_plus"


def test_is_within_im_here_range_rejects_zero_driving():
    assert not is_within_im_here_range(distance_m=5000, driving_duration_s=0)


def test_resolve_im_here_proximity_uses_gym_bd09_without_reconversion():
    from unittest.mock import MagicMock, patch

    from app.baidu_driving import DrivingRouteLeg
    from app.services.checkin import resolve_im_here_proximity

    gym = MagicMock()
    gym.latitude = 31.32
    gym.longitude = 120.62
    captured: list[tuple[float, float]] = []

    def fake_fetch(_olat, _olon, dests):
        captured.extend(dests)
        return [
            DrivingRouteLeg(
                duration_s=180,
                duration_text="3分钟",
                distance_m=800,
                distance_text="0.8公里",
            )
        ]

    with patch("app.services.checkin.user_coords_to_bd09", return_value=(31.30, 120.60)) as mock_align:
        with patch(
            "app.services.checkin.fetch_driving_legs_batched",
            side_effect=fake_fetch,
        ):
            dist_m, within = resolve_im_here_proximity(
                gym, latitude=31.29, longitude=120.59
            )

    assert within is True
    assert dist_m > 0
    assert mock_align.call_count == 1
    assert captured == [(31.32, 120.62)]


def test_resolve_im_here_proximity_bd09ll_skips_geoconv():
    from unittest.mock import MagicMock, patch

    from app.services.checkin import resolve_im_here_proximity

    gym = MagicMock()
    gym.latitude = 31.32
    gym.longitude = 120.62

    with patch("app.services.checkin.user_coords_to_bd09") as mock_align:
        mock_align.return_value = (31.30, 120.60)
        resolve_im_here_proximity(
            gym,
            latitude=31.30,
            longitude=120.60,
            coord_type="bd09ll",
        )

    mock_align.assert_called_once_with(31.30, 120.60, "bd09ll")
