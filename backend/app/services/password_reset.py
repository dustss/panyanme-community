"""密码重置令牌。"""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import PasswordResetToken, User
from app.security import hash_password


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_reset_token(db: Session, *, username: str) -> tuple[User | None, str | None]:
    """返回 (user, plain_token)。用户不存在时 user=None 但仍可假装成功。"""
    user = db.execute(select(User).where(User.username == username)).scalar_one_or_none()
    if user is None:
        return None, None
    plain = secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc) + timedelta(hours=1)
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=_hash_token(plain),
            expires_at=expires,
        )
    )
    db.flush()
    return user, plain


def reset_password_with_token(
    db: Session, *, token: str, new_password: str
) -> None:
    th = _hash_token(token)
    row = db.execute(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == th,
            PasswordResetToken.used_at.is_(None),
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "无效或已使用的重置链接")
    now = datetime.now(timezone.utc)
    if row.expires_at < now:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "重置链接已过期")
    user = db.get(User, row.user_id)
    if user is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "用户不存在")
    user.password_hash = hash_password(new_password)
    row.used_at = now
    db.flush()
