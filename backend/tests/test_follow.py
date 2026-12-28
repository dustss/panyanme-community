"""关注关系校验（无 DB）。"""

from app.models.user_follow import UserFollow


def test_follow_table_has_self_check():
    names = {c.name for c in UserFollow.__table_args__ if hasattr(c, "name")}
    assert "ck_user_follows_not_self" in names
