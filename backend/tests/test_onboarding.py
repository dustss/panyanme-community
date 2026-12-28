"""新手引导 advance_onboarding 行为。"""
from unittest.mock import MagicMock
from uuid import uuid4

from app.models import User
from app.services.onboarding import (
    ALL_TASKS,
    TASK_GYM,
    TASK_PLAN,
    TASK_PROFILE,
    TASK_ROUTE,
    _store_mask,
    advance_onboarding,
    onboarding_status,
)
from app.xp_config import XP_ONBOARDING_TASK


def _user(step: int = 0) -> User:
    return User(
        id=uuid4(),
        username=f"u{uuid4().hex[:8]}",
        nickname="test",
        password_hash="x",
        onboarding_step=step,
        onboarding_completed_at=None,
    )


def test_mark_gym_task_grants_xp_without_auto_complete():
    user = _user(0)
    db = MagicMock()

    with __import__("unittest.mock").mock.patch(
        "app.services.onboarding.grant_xp"
    ) as grant, __import__("unittest.mock").mock.patch(
        "app.services.onboarding.merge_xp_award_results"
    ) as merge:
        grant.return_value = MagicMock(granted=True, delta=XP_ONBOARDING_TASK)
        merge.return_value = MagicMock(
            granted=True,
            delta=XP_ONBOARDING_TASK,
            model_dump=MagicMock(return_value={"granted": True, "delta": XP_ONBOARDING_TASK}),
        )
        out = advance_onboarding(db, user=user, action="follow_gym", gym_id=uuid4())

    assert out["status"]["step"] == 1
    assert user.onboarding_step == _store_mask(TASK_GYM)
    assert out["status"]["tasks"][1]["done"] is True
    assert out["status"]["ready_to_claim"] is False
    assert out["status"]["completed"] is False
    assert user.onboarding_completed_at is None
    assert out["xp_award"] is not None
    db.flush.assert_called()


def test_all_tasks_done_waits_for_manual_claim():
    user = _user(_store_mask(TASK_GYM | TASK_ROUTE | TASK_PROFILE))
    db = MagicMock()

    out = advance_onboarding(db, user=user, action="create_plan")

    assert user.onboarding_step == _store_mask(ALL_TASKS)
    assert user.onboarding_completed_at is None
    assert out["status"]["ready_to_claim"] is True
    assert out["status"]["completed"] is False


def test_finish_completes_without_bonus_xp():
    user = _user(_store_mask(ALL_TASKS))
    db = MagicMock()

    out = advance_onboarding(db, user=user, action="finish")

    assert user.onboarding_completed_at is not None
    assert out["status"]["completed"] is True
    assert out["status"]["ready_to_claim"] is False
    assert out["xp_award"] is None


def test_complete_route_before_gym_task_still_marks_route():
    user = _user(0)
    db = MagicMock()

    with __import__("unittest.mock").mock.patch(
        "app.services.onboarding.grant_xp"
    ) as grant, __import__("unittest.mock").mock.patch(
        "app.services.onboarding.merge_xp_award_results"
    ) as merge:
        grant.return_value = MagicMock(granted=True, delta=XP_ONBOARDING_TASK)
        merge.return_value = MagicMock(
            granted=True,
            delta=XP_ONBOARDING_TASK,
            model_dump=MagicMock(return_value={"granted": True, "delta": XP_ONBOARDING_TASK}),
        )
        out = advance_onboarding(
            db, user=user, action="complete_route", route_id=uuid4()
        )

    assert user.onboarding_step == _store_mask(TASK_ROUTE)
    assert out["status"]["step"] == 1


def test_profile_task_on_avatar_action():
    user = _user(0)
    user.avatar_url = "https://cdn.example/a.webp"
    db = MagicMock()

    with __import__("unittest.mock").mock.patch(
        "app.services.onboarding.grant_xp"
    ) as grant, __import__("unittest.mock").mock.patch(
        "app.services.onboarding.merge_xp_award_results"
    ) as merge:
        grant.return_value = MagicMock(granted=True, delta=XP_ONBOARDING_TASK)
        merge.return_value = MagicMock(
            granted=True,
            delta=XP_ONBOARDING_TASK,
            model_dump=MagicMock(return_value={"granted": True, "delta": XP_ONBOARDING_TASK}),
        )
        out = advance_onboarding(db, user=user, action="upload_avatar")

    assert user.onboarding_step == _store_mask(TASK_PROFILE)
    assert out["status"]["tasks"][0]["key"] == "profile"
    assert out["status"]["tasks"][0]["done"] is True
    assert out["xp_award"] is not None


def test_profile_task_not_done_with_nickname_only_on_sync():
    from app.services.onboarding import compute_task_mask, profile_task_done

    user = _user(0)
    user.nickname = "自定义"
    user.username = "user123"
    assert profile_task_done(user) is False
    db = MagicMock()
    db.execute.return_value.scalar.return_value = False
    assert compute_task_mask(db, user) == 0


def test_skip_marks_completed_without_xp():
    user = _user(0)
    db = MagicMock()

    out = advance_onboarding(db, user=user, action="skip")

    assert user.onboarding_completed_at is not None
    assert out["xp_award"] is None


def test_onboarding_status_ready_to_claim():
    user = _user(_store_mask(ALL_TASKS))
    st = onboarding_status(user)
    assert st["ready_to_claim"] is True
    assert st["completed"] is False
    assert st["step"] == 4


def test_onboarding_status_counts_tasks():
    user = _user(_store_mask(TASK_GYM | TASK_PLAN))
    st = onboarding_status(user)
    assert st["step"] == 2
    assert st["total_steps"] == 4
    assert st["tasks"][1]["done"] is True
    assert st["tasks"][2]["done"] is False
    assert st["tasks"][3]["done"] is True
