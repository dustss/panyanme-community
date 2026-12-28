"""成就发放幂等性。"""
from unittest.mock import MagicMock, patch
from uuid import uuid4

from datetime import datetime, timezone

from app.models import UserAchievement
from app.schemas.gym_challenge import UserAchievementOut
from app.services.achievements import _grant


def test_user_achievement_out_from_orm_row():
    row = UserAchievement(
        id=uuid4(),
        user_id=uuid4(),
        achievement_key="first_send",
        title="初出茅庐",
        description="完成第一条线路",
        earned_at=datetime.now(timezone.utc),
    )
    out = UserAchievementOut.model_validate(row)
    assert out.achievement_key == "first_send"
    assert out.title == "初出茅庐"


def test_grant_skips_duplicate_without_notification():
    db = MagicMock()
    db.execute.return_value.scalar_one_or_none.return_value = None

    row = _grant(db, user_id=uuid4(), key="first_send")

    assert row is None
    db.get.assert_not_called()


def test_grant_notifies_only_after_insert():
    user_id = uuid4()
    achievement_id = uuid4()
    achievement = UserAchievement(
        id=achievement_id,
        user_id=user_id,
        achievement_key="first_send",
        title="初出茅庐",
        description="完成第一条线路",
    )
    db = MagicMock()
    db.execute.return_value.scalar_one_or_none.return_value = achievement_id
    db.get.return_value = achievement

    with patch("app.services.achievements.notify_achievement_earned") as notify:
        row = _grant(db, user_id=user_id, key="first_send")

    assert row is achievement
    db.get.assert_called_once_with(UserAchievement, achievement_id)
    notify.assert_called_once_with(db, user_id=user_id, achievement=achievement)
