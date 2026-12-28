"""Unit tests for WeChat mini-program auth service."""
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.models import MpExchangeToken, OAuthIdentity, User, UserRole
from app.services import wechat_miniprogram_auth as svc


def test_generate_unique_username_avoids_collision():
    db = MagicMock()
    existing = User(
        id=uuid4(),
        username="wx_abcdef12",
        nickname="wx_abcdef12",
        password_hash=None,
        role=UserRole.normal,
    )
    db.query.return_value.filter.return_value.first.side_effect = [existing, None]
    name = svc._generate_unique_username(db, "0123456789abcdef12")
    assert name == "wx_abcdef12_1"


def test_user_needs_profile_detects_default_account():
    user = User(
        id=uuid4(),
        username="wx_abcdef12",
        nickname="wx_abcdef12",
        password_hash=None,
        role=UserRole.normal,
    )
    assert svc.user_needs_profile(user) is True


def test_user_needs_profile_false_when_customized():
    user = User(
        id=uuid4(),
        username="wx_abcdef12",
        nickname="攀岩爱好者",
        password_hash=None,
        role=UserRole.normal,
    )
    assert svc.user_needs_profile(user) is False


def test_bind_existing_user_with_code_links_openid():
    db = MagicMock()
    user_id = uuid4()
    user = User(
        id=user_id,
        username="legacy_user",
        nickname="老用户",
        password_hash="hashed",
        role=UserRole.normal,
    )

    db.query.return_value.filter.return_value.first.side_effect = [
        user,  # username lookup
        None,  # openid identity
        None,  # user mp identity
    ]

    with patch.object(svc, "jscode2session", return_value={"openid": "oBindOpenId1", "session_key": "sk"}):
        with patch.object(svc, "verify_password", return_value=True):
            with patch.object(svc, "create_exchange_token", return_value=("bind-token", 60)):
                with patch("app.services.last_seen.touch_last_seen"):
                    token, ttl, got = svc.bind_existing_user_with_code(
                        db,
                        code="wx-code",
                        username="legacy_user",
                        password="secret",
                    )

    assert token == "bind-token"
    assert ttl == 60
    assert got is user
    assert db.add.called


def test_bind_reclaims_disposable_wx_placeholder():
    db = MagicMock()
    user_id = uuid4()
    placeholder_id = uuid4()
    user = User(
        id=user_id,
        username="legacy_user",
        nickname="老用户",
        password_hash="hashed",
        role=UserRole.normal,
    )
    placeholder = User(
        id=placeholder_id,
        username="wx_abcdef12",
        nickname="wx_abcdef12",
        password_hash=None,
        role=UserRole.normal,
    )
    existing = OAuthIdentity(
        id=uuid4(),
        user_id=placeholder_id,
        provider=svc.WECHAT_MP_PROVIDER,
        provider_user_id="oReclaimOpenId",
    )

    db.query.return_value.filter.return_value.first.side_effect = [
        user,
        existing,
        None,
    ]
    db.get.side_effect = lambda _id, uid=placeholder_id: placeholder if uid == placeholder_id else None
    db.execute.return_value.scalar_one.return_value = 0

    with patch.object(svc, "jscode2session", return_value={"openid": "oReclaimOpenId"}):
        with patch.object(svc, "verify_password", return_value=True):
            with patch.object(svc, "create_exchange_token", return_value=("bind-token", 60)):
                with patch("app.services.last_seen.touch_last_seen"):
                    token, ttl, got = svc.bind_existing_user_with_code(
                        db,
                        code="wx-code",
                        username="legacy_user",
                        password="secret",
                    )

    assert token == "bind-token"
    assert got is user
    db.delete.assert_called_once_with(placeholder)
    assert db.add.called


def test_bind_rejects_openid_bound_to_other_user():
    db = MagicMock()
    other_id = uuid4()
    user = User(
        id=uuid4(),
        username="legacy_user",
        nickname="老用户",
        password_hash="hashed",
        role=UserRole.normal,
    )
    existing = OAuthIdentity(
        id=uuid4(),
        user_id=other_id,
        provider=svc.WECHAT_MP_PROVIDER,
        provider_user_id="oTakenOpenId",
    )
    other_user = User(
        id=other_id,
        username="real_other",
        nickname="other",
        password_hash="hashed",
        role=UserRole.normal,
    )

    db.query.return_value.filter.return_value.first.side_effect = [
        user,
        existing,
    ]
    db.get.return_value = other_user

    with patch.object(svc, "jscode2session", return_value={"openid": "oTakenOpenId"}):
        with patch.object(svc, "verify_password", return_value=True):
            with pytest.raises(HTTPException) as exc:
                svc.bind_existing_user_with_code(
                    db,
                    code="wx-code",
                    username="legacy_user",
                    password="secret",
                )
    assert exc.value.status_code == 409


def test_consume_exchange_token_rejects_used():
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = None
    with pytest.raises(HTTPException) as exc:
        svc.consume_exchange_token(db, "invalid-token")
    assert exc.value.status_code == 401


def test_consume_exchange_token_allows_replay_within_ttl():
    user_id = uuid4()
    user = User(
        id=user_id,
        username="wx_replay",
        nickname="wx_replay",
        password_hash=None,
        role=UserRole.normal,
    )
    used_at = datetime.now(timezone.utc) - timedelta(seconds=5)
    row = MpExchangeToken(
        user_id=user_id,
        token_hash="hash",
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=55),
        used_at=used_at,
    )
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = row
    db.get.return_value = user

    got = svc.consume_exchange_token(db, "plain-token")

    assert got is user
    assert row.used_at == used_at


@patch("app.services.wechat_miniprogram_auth.jscode2session")
def test_login_with_code_creates_user(mock_jscode):
    mock_jscode.return_value = {"openid": "oTestOpenId123456", "session_key": "sk"}
    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = None
    db.get.return_value = None

    user_obj = User(
        id=uuid4(),
        username="wx_12345678",
        nickname="wx_12345678",
        password_hash=None,
        role=UserRole.normal,
    )

    def flush_side_effect():
        if not hasattr(user_obj, "_flushed"):
            user_obj._flushed = True

    db.flush.side_effect = flush_side_effect

    with patch.object(svc, "find_or_create_user_for_openid", return_value=user_obj):
        with patch.object(svc, "create_exchange_token", return_value=("plain-token", 60)):
            with patch("app.services.last_seen.touch_last_seen"):
                token, ttl, user = svc.login_with_code(db, "wx-code")
    assert token == "plain-token"
    assert ttl == 60
    assert user is user_obj


@patch("app.services.wechat_miniprogram_auth.httpx.Client")
def test_jscode2session_maps_wechat_error(mock_client_cls):
    mock_resp = MagicMock()
    mock_resp.json.return_value = {"errcode": 40029, "errmsg": "invalid code"}
    mock_resp.raise_for_status.return_value = None
    mock_client_cls.return_value.__enter__.return_value.get.return_value = mock_resp

    with patch.object(svc.settings, "wechat_miniprogram_app_id", "appid"):
        with patch.object(svc.settings, "wechat_miniprogram_app_secret", "secret"):
            with pytest.raises(HTTPException) as exc:
                svc.jscode2session("bad-code")
    assert exc.value.status_code == 401
