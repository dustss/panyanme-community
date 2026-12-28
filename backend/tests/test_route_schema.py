"""Route create validation for wall uploads and puzzle submissions."""
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.route import RouteCreate


def _base_payload() -> dict:
    return {
        "gym_id": str(uuid4()),
        "difficulty": "V3",
        "image_url": "/uploads/main.webp",
        "image_thumb_url": "/uploads/main-thumb.webp",
    }


def _hold(ordinal: int) -> dict:
    y = round(0.8 - ordinal * 0.1, 5)
    return {
        "ordinal": ordinal,
        "polygon": [[0.1, y], [0.16, y], [0.16, y - 0.04], [0.1, y - 0.04]],
        "cx": 0.13,
        "cy": y - 0.02,
        "bbox_x": 0.1,
        "bbox_y": y - 0.04,
        "bbox_w": 0.06,
        "bbox_h": 0.04,
        "area_frac": 0.002,
        "role": "normal",
    }


def test_wall_selection_route_allows_missing_holds():
    """主图上传链路不能因缺少 holds 几何而拒绝建线（vision 旧版可无 selection_holds）。"""
    payload = RouteCreate(
        **{
            **_base_payload(),
            "source_image_url": "/uploads/source.webp",
            "source_image_thumb_url": "/uploads/source-thumb.webp",
            "holds": [],
        }
    )
    assert payload.source_image_url == "/uploads/source.webp"
    assert payload.holds == []


def test_wall_selection_route_accepts_brain_climb_holds():
    payload = RouteCreate(
        **{
            **_base_payload(),
            "source_image_url": "/uploads/source.webp",
            "source_image_thumb_url": "/uploads/source-thumb.webp",
            "holds": [_hold(1), _hold(2), _hold(3)],
        }
    )
    assert len(payload.holds) == 3


def test_puzzle_submission_still_requires_holds():
    with pytest.raises(ValidationError, match="puzzle_submission requires at least 3 holds"):
        RouteCreate(
            **{
                **_base_payload(),
                "puzzle_submission": True,
                "holds": [_hold(1), _hold(2)],
            }
        )
