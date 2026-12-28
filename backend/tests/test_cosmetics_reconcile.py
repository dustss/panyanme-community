"""cosmetics_reconcile 逻辑（无 DB，用简单 stub）。"""

from types import SimpleNamespace
from unittest.mock import MagicMock

from app.services.cosmetics_reconcile import reconcile_user_cosmetics
from app.xp_config import cosmetics_unlocked_through_level, level_from_xp


def _user_stub(*, xp_total: int, unlocked=None, frame=None, prefix=None):
    return SimpleNamespace(
        xp_total=xp_total,
        unlocked_cosmetic_keys=list(unlocked or []),
        equipped_avatar_frame_key=frame,
        equipped_title_prefix_key=prefix,
    )


def test_reconcile_merges_expected_keys():
    user = _user_stub(xp_total=500, unlocked=["frame_bronze"])
    db = MagicMock()
    changed = reconcile_user_cosmetics(db, user)
    assert changed is True
    level = level_from_xp(500)
    expected = cosmetics_unlocked_through_level(level)
    for k in expected:
        assert k in user.unlocked_cosmetic_keys
    assert "frame_bronze" in user.unlocked_cosmetic_keys
    db.commit.assert_called_once()


def test_reconcile_idempotent_when_complete():
    level = level_from_xp(40)
    keys = cosmetics_unlocked_through_level(level)
    user = _user_stub(xp_total=40, unlocked=list(keys))
    db = MagicMock()
    assert reconcile_user_cosmetics(db, user) is False
    db.commit.assert_not_called()
