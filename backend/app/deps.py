"""Common FastAPI dependencies: current user + role guards."""
from typing import Optional
from uuid import UUID

import jwt
from fastapi import Cookie, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User, UserRole
from app.security import decode_access_token


ACCESS_COOKIE_NAME = "access_token"


def _resolve_user(
    db: Session,
    access_token: Optional[str],
) -> Optional[User]:
    if not access_token:
        return None
    try:
        payload = decode_access_token(access_token)
    except jwt.PyJWTError:
        return None
    sub = payload.get("sub")
    if not sub:
        return None
    try:
        user_id = UUID(sub)
    except (ValueError, TypeError):
        return None
    return db.get(User, user_id)


def get_current_user_optional(
    request: Request,
    db: Session = Depends(get_db),
    access_token: Optional[str] = Cookie(default=None, alias=ACCESS_COOKIE_NAME),
) -> Optional[User]:
    user = _resolve_user(db, access_token)
    if user is not None:
        from app.services.last_seen import touch_last_seen

        touch_last_seen(db, user.id)
        # 给 slowapi 的 user_or_ip key_func 提供命中用户 id 的能力
        request.state.user_id = str(user.id)
    return user


def get_current_user(
    user: Optional[User] = Depends(get_current_user_optional),
) -> User:
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )
    return user


def require_uploader_or_admin(
    user: User = Depends(get_current_user),
) -> User:
    if user.role not in (UserRole.uploader, UserRole.admin):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Requires uploader or admin role",
        )
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    """治理接口专用：务必配合 HTTPS、强 JWT_SECRET、登录限速与最小暴露面。"""
    if user.role != UserRole.admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Requires admin role",
        )
    return user
