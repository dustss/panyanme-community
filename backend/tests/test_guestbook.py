"""留言墙 schema 与模型（无 DB）。"""
import inspect

import pytest
from pydantic import ValidationError

from app.api import guestbook as guestbook_api
from app.models.guestbook import GuestbookMessage
from app.schemas.guestbook import GuestbookCreate


def test_guestbook_table_name():
    assert GuestbookMessage.__tablename__ == "guestbook_messages"


def test_guestbook_body_strips_nul_and_trims():
    row = GuestbookCreate(body="  今天去抱石\x00啦  ")
    assert row.body == "今天去抱石啦"


def test_guestbook_body_rejects_blank():
    with pytest.raises(ValidationError):
        GuestbookCreate(body="   ")


def test_guestbook_body_max_length():
    GuestbookCreate(body="好" * 500)
    with pytest.raises(ValidationError):
        GuestbookCreate(body="好" * 501)


def test_guestbook_out_imports_user_brief():
    from app.services import guestbook as svc

    src = inspect.getsource(svc)
    assert "from app.schemas.common import UserBrief" in src
    assert "UserBrief.model_validate" in src


def test_create_endpoint_uses_guestbook_ratelimit():
    src = inspect.getsource(guestbook_api.create_message)
    assert "ratelimit_guestbook" in src
    assert "get_current_user" in src


def test_like_endpoint_uses_guestbook_like_ratelimit():
    src = inspect.getsource(guestbook_api.upsert_like)
    assert "ratelimit_guestbook_like" in src
    assert "get_current_user" in src


def test_guestbook_like_table_name():
    from app.models.guestbook import GuestbookLike

    assert GuestbookLike.__tablename__ == "guestbook_likes"
