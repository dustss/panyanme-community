"""Password set/change helpers for OAuth-only accounts."""
from typing import Optional
from uuid import uuid4

import pytest

from app.models import User
from app.schemas.auth import LoginRequest, SetPasswordRequest


def _user(*, password_hash: Optional[str] = None) -> User:
    return User(
        id=uuid4(),
        username=f"u{uuid4().hex[:8]}",
        nickname="test",
        password_hash=password_hash,
    )


def test_user_has_password_property():
    assert _user(password_hash=None).has_password is False
    assert _user(password_hash="hashed").has_password is True


def test_login_request_strips_username():
    req = LoginRequest(username="  Dusts  ", password="pass1234")
    assert req.username == "Dusts"


def test_set_password_request_strength():
    with pytest.raises(ValueError, match="字母和数字"):
        SetPasswordRequest(new_password="12345678")
    req = SetPasswordRequest(new_password="pass1234")
    assert req.new_password == "pass1234"
