"""WeChat mini-program login (jscode2session) and web-view cookie exchange."""
from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple
from uuid import UUID

import httpx
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Gym, MpExchangeToken, OAuthIdentity, Route, User, UserRole
from app.security import create_access_token, verify_password

log = logging.getLogger(__name__)

WECHAT_MP_PROVIDER = "wechat_mp"
JSCODE2SESSION_URL = "https://api.weixin.qq.com/sns/jscode2session"


class WechatMiniprogramNotConfiguredError(RuntimeError):
    pass


def _require_mp_credentials() -> Tuple[str, str]:
    app_id = (settings.wechat_miniprogram_app_id or "").strip()
    app_secret = (settings.wechat_miniprogram_app_secret or "").strip()
    if not app_id or not app_secret:
        raise WechatMiniprogramNotConfiguredError("WeChat mini-program credentials missing")
    return app_id, app_secret


def jscode2session(code: str) -> dict:
    app_id, app_secret = _require_mp_credentials()
    params = {
        "appid": app_id,
        "secret": app_secret,
        "js_code": code,
        "grant_type": "authorization_code",
    }
    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.get(JSCODE2SESSION_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
    except httpx.HTTPError as exc:
        log.warning("jscode2session http error: %s", exc)
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            "微信登录服务暂时不可用，请稍后重试",
        ) from exc

    if data.get("errcode"):
        log.warning(
            "jscode2session failed errcode=%s errmsg=%s",
            data.get("errcode"),
            data.get("errmsg"),
        )
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "微信登录失败，请重新打开小程序",
        )
    openid = (data.get("openid") or "").strip()
    if not openid:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "微信登录响应无效")
    return data


def _hash_exchange_token(plain: str) -> str:
    return hashlib.sha256(plain.encode("utf-8")).hexdigest()


def _generate_unique_username(db: Session, openid: str) -> str:
    base = f"wx_{openid[-8:].lower()}"
    candidate = base
    suffix = 0
    while db.query(User.id).filter(User.username == candidate).first():
        suffix += 1
        candidate = f"{base}_{suffix}"
    return candidate


def find_or_create_user_for_openid(
    db: Session,
    *,
    openid: str,
    union_id: Optional[str],
    raw_profile: Optional[dict],
) -> User:
    identity = (
        db.query(OAuthIdentity)
        .filter(
            OAuthIdentity.provider == WECHAT_MP_PROVIDER,
            OAuthIdentity.provider_user_id == openid,
        )
        .first()
    )
    if identity:
        user = db.get(User, identity.user_id)
        if not user:
            raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "账号数据异常")
        if union_id and not identity.union_id:
            identity.union_id = union_id
        return user

    username = _generate_unique_username(db, openid)
    user = User(
        username=username,
        nickname=username,
        password_hash=None,
        role=UserRole.normal,
    )
    db.add(user)
    db.flush()
    db.add(
        OAuthIdentity(
            user_id=user.id,
            provider=WECHAT_MP_PROVIDER,
            provider_user_id=openid,
            union_id=union_id,
            raw_profile=raw_profile,
        )
    )
    return user


def create_exchange_token(db: Session, user_id: UUID) -> Tuple[str, int]:
    plain = secrets.token_urlsafe(32)
    ttl = settings.mp_exchange_token_ttl_sec
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl)
    row = MpExchangeToken(
        user_id=user_id,
        token_hash=_hash_exchange_token(plain),
        expires_at=expires_at,
    )
    db.add(row)
    db.flush()
    return plain, ttl


def user_needs_profile(user: User) -> bool:
    """旧版 wx_* 占位账号尚未设置头像与昵称时，需在小程序内补全资料。"""
    if user.avatar_url:
        return False
    return user.nickname == user.username and user.username.startswith("wx_")


def peek_exchange_token_user(db: Session, exchange_token: str) -> User:
    """校验 exchange_token 有效且未使用，但不消耗（供登录后补全资料）。"""
    token_hash = _hash_exchange_token(exchange_token.strip())
    now = datetime.now(timezone.utc)
    row = (
        db.query(MpExchangeToken)
        .filter(
            MpExchangeToken.token_hash == token_hash,
            MpExchangeToken.used_at.is_(None),
            MpExchangeToken.expires_at > now,
        )
        .first()
    )
    if not row:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "登录凭证无效或已过期，请重新打开小程序")
    user = db.get(User, row.user_id)
    if not user:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "账号不存在")
    return user


def _find_valid_exchange_token_row(db: Session, exchange_token: str) -> Optional[MpExchangeToken]:
    """查找未过期的 exchange token（含已兑换、供 WebView 重载幂等处理）。"""
    token_hash = _hash_exchange_token(exchange_token.strip())
    now = datetime.now(timezone.utc)
    return (
        db.query(MpExchangeToken)
        .filter(
            MpExchangeToken.token_hash == token_hash,
            MpExchangeToken.expires_at > now,
        )
        .first()
    )


def consume_exchange_token(db: Session, exchange_token: str) -> User:
    row = _find_valid_exchange_token_row(db, exchange_token)
    if not row:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "登录凭证无效或已过期，请重新打开小程序")

    now = datetime.now(timezone.utc)
    if row.used_at is None:
        row.used_at = now
    user = db.get(User, row.user_id)
    if not user:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "账号不存在")
    return user


def _openid_identity(db: Session, openid: str) -> Optional[OAuthIdentity]:
    return (
        db.query(OAuthIdentity)
        .filter(
            OAuthIdentity.provider == WECHAT_MP_PROVIDER,
            OAuthIdentity.provider_user_id == openid,
        )
        .first()
    )


def _user_mp_identity(db: Session, user_id: UUID) -> Optional[OAuthIdentity]:
    return (
        db.query(OAuthIdentity)
        .filter(
            OAuthIdentity.provider == WECHAT_MP_PROVIDER,
            OAuthIdentity.user_id == user_id,
        )
        .first()
    )


def _is_reclaimable_mp_placeholder(db: Session, user: User) -> bool:
    """微信一键登录自动创建的 wx_* 占位账号，无密码且无自建岩馆/线路时可回收绑定。"""
    if user.password_hash:
        return False
    if not user.username.startswith("wx_"):
        return False
    gym_count = db.execute(
        select(func.count(Gym.id)).where(Gym.created_by_user_id == user.id)
    ).scalar_one()
    route_count = db.execute(
        select(func.count(Route.id)).where(Route.created_by_user_id == user.id)
    ).scalar_one()
    return gym_count == 0 and route_count == 0


def _reclaim_openid_if_placeholder(
    db: Session,
    *,
    openid_identity: OAuthIdentity,
    target_user_id: UUID,
) -> Optional[OAuthIdentity]:
    """若 openid 挂在可丢弃的 wx_* 占位号上，删除占位号以便改绑到老账号。"""
    if openid_identity.user_id == target_user_id:
        return openid_identity

    bound_user = db.get(User, openid_identity.user_id)
    if not bound_user or not _is_reclaimable_mp_placeholder(db, bound_user):
        return openid_identity

    log.info(
        "reclaim wx placeholder username=%s for bind target_user_id=%s",
        bound_user.username,
        target_user_id,
    )
    db.delete(bound_user)
    db.flush()
    return None


def bind_existing_user_with_code(
    db: Session,
    *,
    code: str,
    username: str,
    password: str,
) -> Tuple[str, int, User]:
    """老用户账号密码验证通过后，将当前微信 openid 绑定到该账号。"""
    session = jscode2session(code)
    openid = session["openid"]
    union_id = (session.get("unionid") or "").strip() or None
    raw_profile = {k: session.get(k) for k in ("session_key", "unionid") if session.get(k)}

    user = db.query(User).filter(User.username == username.strip()).first()
    if not user or not user.password_hash or not verify_password(password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "用户名或密码错误")

    openid_identity = _openid_identity(db, openid)
    if openid_identity and openid_identity.user_id != user.id:
        openid_identity = _reclaim_openid_if_placeholder(
            db,
            openid_identity=openid_identity,
            target_user_id=user.id,
        )
    if openid_identity and openid_identity.user_id != user.id:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "该微信已绑定其他账号，请使用微信直接登录或联系站点维护者",
        )

    user_identity = _user_mp_identity(db, user.id)
    if user_identity and user_identity.provider_user_id != openid:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "该账号已绑定其他微信，请使用原微信登录",
        )

    if not openid_identity:
        db.add(
            OAuthIdentity(
                user_id=user.id,
                provider=WECHAT_MP_PROVIDER,
                provider_user_id=openid,
                union_id=union_id,
                raw_profile=raw_profile or None,
            )
        )
    elif union_id and not openid_identity.union_id:
        openid_identity.union_id = union_id

    from app.services.last_seen import touch_last_seen

    touch_last_seen(db, user.id, force=True)

    exchange_token, expires_in = create_exchange_token(db, user.id)
    return exchange_token, expires_in, user


def login_with_code(db: Session, code: str) -> Tuple[str, int, User]:
    session = jscode2session(code)
    openid = session["openid"]
    union_id = (session.get("unionid") or "").strip() or None
    raw_profile = {k: session.get(k) for k in ("session_key", "unionid") if session.get(k)}

    user = find_or_create_user_for_openid(
        db,
        openid=openid,
        union_id=union_id,
        raw_profile=raw_profile or None,
    )

    from app.services.last_seen import touch_last_seen

    touch_last_seen(db, user.id, force=True)

    exchange_token, expires_in = create_exchange_token(db, user.id)
    return exchange_token, expires_in, user


def issue_jwt_for_user(user: User) -> str:
    return create_access_token(user.id, user.role.value)
