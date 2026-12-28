"""Auth endpoints: signup / login / logout / me / avatar upload."""
import logging
from io import BytesIO
from typing import Optional
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import ACCESS_COOKIE_NAME, get_current_user
from app.login_guard import check_locked, record_failure, reset as reset_failures
from app.models import User, UserRole
from app.ratelimit import client_ip, limiter, user_or_ip
from app.quota import get_route_create_quota
from app.schemas.auth import (
    AuthResponse,
    ChangePasswordRequest,
    SetPasswordRequest,
    DeleteAccountRequest,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    MpExchangeRequest,
    MpExchangeResponse,
    ResetPasswordRequest,
    RouteCreateQuotaOut,
    SignupRequest,
    WechatMiniprogramBindRequest,
    WechatMiniprogramLoginRequest,
    WechatMiniprogramLoginResponse,
)
from app.schemas.user import UpdateMeRequest, UserOut
from app.security import create_access_token, hash_password, verify_password
from app.storage import make_default_storage
from app.image_webp import encode_webp

log = logging.getLogger(__name__)

router = APIRouter()


def _clean_nickname(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    forbidden = {"\x00", "\r", "\n", "\t"}
    if any(c in cleaned for c in forbidden) or any(ord(c) < 0x20 for c in cleaned):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "昵称含有不允许的字符")
    if len(cleaned) > 32:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "昵称不能超过 32 个字符")
    return cleaned


def _avatar_content_type_ok(file: UploadFile) -> bool:
    allowed = {
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/heic",
        "image/heif",
    }
    ct = (file.content_type or "").strip().lower()
    if ct in allowed:
        return True
    fn = (file.filename or "").lower()
    if fn.endswith((".heic", ".heif")) and ct in (
        "application/octet-stream",
        "binary/octet-stream",
        "",
    ):
        return True
    return False


_MAX_BYTES = 4 * 1024 * 1024
_MAX_DIM = 512


def _user_out_with_onboarding_xp(
    user: User, ob: dict | None
) -> UserOut:
    out = UserOut.model_validate(user)
    if not ob:
        return out
    from app.schemas.xp import XpAwardOut

    xp = ob.get("xp_award")
    if xp:
        return out.model_copy(update={"xp_award": XpAwardOut.model_validate(xp)})
    return out


def _advance_profile_onboarding(db: Session, user: User, *, action: str) -> dict | None:
    if user.onboarding_completed_at is not None:
        return None
    from app.services.onboarding import advance_onboarding, profile_task_done

    if not profile_task_done(user):
        return None
    return advance_onboarding(db, user=user, action=action)


def _find_login_user(db: Session, username: str) -> Optional[User]:
    """精确匹配优先；手机键盘常把首字母大写，故仅一条不区分大小写命中时也接受。"""
    name = (username or "").strip()
    if not name:
        return None
    user = db.query(User).filter(User.username == name).first()
    if user:
        return user
    matches = (
        db.query(User)
        .filter(func.lower(User.username) == name.lower())
        .limit(2)
        .all()
    )
    if len(matches) == 1:
        return matches[0]
    return None


def _set_auth_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=token,
        max_age=settings.jwt_expire_minutes * 60,
        httponly=True,
        samesite=settings.cookie_samesite,
        secure=settings.effective_cookie_secure,
        path="/",
    )


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit(lambda: settings.ratelimit_signup)
def signup(
    request: Request,
    payload: SignupRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    if db.query(User).filter(User.username == payload.username).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "Username already taken")
    user = User(
        username=payload.username,
        nickname=payload.nickname or payload.username,
        password_hash=hash_password(payload.password),
        role=UserRole.normal,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    log.info("signup ok username=%s ip=%s", payload.username, client_ip(request))

    from app.services.last_seen import touch_last_seen

    touch_last_seen(db, user.id, force=True)

    token = create_access_token(user.id, user.role.value)
    _set_auth_cookie(response, token)
    return AuthResponse(user=UserOut.model_validate(user))


@router.post("/login", response_model=AuthResponse)
@limiter.limit(lambda: settings.ratelimit_login)
def login(
    request: Request,
    payload: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    ip = client_ip(request)
    username = payload.username.strip()
    locked, remaining = check_locked(ip, username)
    if locked:
        # 安全提示但不暴露具体阈值
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"登录失败次数过多，请于 {remaining} 秒后再试",
            headers={"Retry-After": str(remaining)},
        )

    user = _find_login_user(db, username)
    if user and not user.password_hash:
        record_failure(ip, username)
        log.warning("login failed (no password) username=%s ip=%s", username, ip)
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "该账号尚未设置密码。若通过微信注册，请先在小程序登录后于「我的 → 设置」中新增密码",
        )
    if not user or not verify_password(payload.password, user.password_hash):
        record_failure(ip, username)
        log.warning("login failed username=%s ip=%s", username, ip)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "用户名或密码不正确")

    reset_failures(ip, username)
    log.info("login ok username=%s ip=%s", user.username, ip)

    from app.services.last_seen import touch_last_seen

    touch_last_seen(db, user.id, force=True)

    token = create_access_token(user.id, user.role.value)
    _set_auth_cookie(response, token)
    return AuthResponse(user=UserOut.model_validate(user))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(response: Response):
    response.delete_cookie(ACCESS_COOKIE_NAME, path="/")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserOut)
def me(
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.services.cosmetics_reconcile import reconcile_user_cosmetics

    reconcile_user_cosmetics(db, current)
    return UserOut.model_validate(current)


@router.get("/me/route-create-quota", response_model=RouteCreateQuotaOut)
def me_route_create_quota(
    gym_id: Optional[UUID] = Query(
        None,
        description="若提供且当前用户为该馆岩馆管理员：仅返回该馆月度额度且不计角色每日；否则返回角色每日（计数不含所管岩馆内当日创建）",
    ),
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = get_route_create_quota(db, current, settings, target_gym_id=gym_id)
    return RouteCreateQuotaOut(
        used_today=q.used_today,
        daily_limit=q.daily_limit,
        can_create_more=q.can_create_more,
        gym_admin_month_used=q.gym_admin_month_used,
        gym_admin_month_limit=q.gym_admin_month_limit,
    )


@router.patch("/me", response_model=UserOut)
@limiter.limit(lambda: settings.ratelimit_profile_update, key_func=user_or_ip)
def update_me(
    request: Request,
    payload: UpdateMeRequest,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """更新当前登录用户的昵称 / 个人简介。

    - bio 上限 140 字符，由 pydantic 卡死；
    - 仅写入 payload 中显式提供的字段（PATCH 语义），未提供的字段不变；
    - bio 传 null 或空字符串视为清空。
    """
    data = payload.model_dump(exclude_unset=True)
    old_nickname = current.nickname
    if "nickname" in data and data["nickname"]:
        current.nickname = data["nickname"]
    if "bio" in data:
        current.bio = data["bio"]

    unlocked = set(current.unlocked_cosmetic_keys or [])
    from app.xp_config import all_cosmetic_keys

    allowed = all_cosmetic_keys()

    def _apply_equipped_frame(v: object) -> None:
        if v is None or v == "":
            current.equipped_avatar_frame_key = None
            return
        if not isinstance(v, str):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "无效的头像相框")
        if not v.startswith("frame_"):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "无效的头像相框")
        if v not in allowed or v not in unlocked:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "尚未解锁该头像相框或不可装备"
            )
        current.equipped_avatar_frame_key = v

    def _apply_equipped_prefix(v: object) -> None:
        if v is None or v == "":
            current.equipped_title_prefix_key = None
            return
        if not isinstance(v, str):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "无效的昵称前缀")
        if not v.startswith("prefix_"):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "无效的昵称前缀")
        if v not in allowed or v not in unlocked:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, "尚未解锁该昵称前缀或不可装备"
            )
        current.equipped_title_prefix_key = v

    if "equipped_avatar_frame_key" in data:
        _apply_equipped_frame(data["equipped_avatar_frame_key"])
    if "equipped_title_prefix_key" in data:
        _apply_equipped_prefix(data["equipped_title_prefix_key"])

    ob = None
    nickname_changed = "nickname" in data and current.nickname != old_nickname
    bio_set = "bio" in data and bool((current.bio or "").strip())
    if current.onboarding_completed_at is None and (nickname_changed or bio_set):
        from app.services.onboarding import advance_onboarding

        ob = advance_onboarding(db, user=current, action="update_profile")

    db.commit()
    db.refresh(current)
    return _user_out_with_onboarding_xp(current, ob)


@router.post("/delete-account", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_change_password, key_func=user_or_ip)
def delete_my_account(
    request: Request,
    payload: DeleteAccountRequest,
    response: Response,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """注销当前登录账号（需验证密码）。

    - 管理员账号不可自助注销；
    - 若名下仍有创建的岩馆 / 线路，返回 409；
    - 成功后会清除登录 cookie。
    """
    if not current.password_hash or not verify_password(payload.password, current.password_hash):
        log.warning(
            "delete_account failed (wrong password) username=%s ip=%s",
            current.username,
            client_ip(request),
        )
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "密码不正确")

    from app.services.user_deletion import delete_user_account

    delete_user_account(db, current)

    log.info(
        "delete_account ok username=%s ip=%s",
        current.username,
        client_ip(request),
    )

    response.delete_cookie(ACCESS_COOKIE_NAME, path="/")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/set-password", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_change_password, key_func=user_or_ip)
def set_password(
    request: Request,
    payload: SetPasswordRequest,
    response: Response,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """为尚未设置密码的账号首次设置密码（如微信小程序注册）。"""
    if current.password_hash:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "账号已设置密码，请使用修改密码",
        )

    current.password_hash = hash_password(payload.new_password)
    db.commit()

    log.info(
        "set_password ok username=%s ip=%s",
        current.username,
        client_ip(request),
    )

    token = create_access_token(current.id, current.role.value)
    _set_auth_cookie(response, token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_change_password, key_func=user_or_ip)
def change_password(
    request: Request,
    payload: ChangePasswordRequest,
    response: Response,
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """修改当前登录用户的密码。

    - 必须提供正确的当前密码；
    - 新密码长度 ≥ 8 且必须同时包含字母和数字（与注册一致）；
    - 不允许与当前密码完全相同；
    - 修改成功后会重新签发 access cookie，让本会话保持登录。
      （JWT 无服务端撤销列表，其它登录会话仍会用到旧 token 失效到期；
       若以后需要"全端登出"语义，可在 User 上加 password_changed_at
       并在 deps 里校验 iat。）
    """
    if not current.password_hash:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "当前账号未设置密码，请先在设置中设置密码",
        )
    if not verify_password(payload.current_password, current.password_hash):
        log.warning(
            "change_password failed (wrong current) username=%s ip=%s",
            current.username,
            client_ip(request),
        )
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "当前密码不正确")

    if payload.current_password == payload.new_password:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "新密码不能与当前密码相同")

    current.password_hash = hash_password(payload.new_password)
    db.commit()

    log.info(
        "change_password ok username=%s ip=%s",
        current.username,
        client_ip(request),
    )

    token = create_access_token(current.id, current.role.value)
    _set_auth_cookie(response, token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _save_user_avatar_from_upload(user: User, file: UploadFile, db: Session) -> None:
    if not _avatar_content_type_ok(file):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Unsupported image type; allowed: JPEG, PNG, WebP, HEIC/HEIF",
        )
    raw = file.file.read(_MAX_BYTES + 1)
    if len(raw) > _MAX_BYTES:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            "Avatar exceeds 4MB limit",
        )
    try:
        Image.open(BytesIO(raw)).verify()
        img = Image.open(BytesIO(raw))
        img = ImageOps.exif_transpose(img)
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Not a valid image: {e}")

    if max(img.size) > _MAX_DIM:
        img.thumbnail((_MAX_DIM, _MAX_DIM))
    webp_bytes, _ext, content_type = encode_webp(img, 85)

    storage = make_default_storage()
    old_avatar = user.avatar_url
    new_url = storage.save(
        BytesIO(webp_bytes),
        f"{user.username}_avatar.webp",
        content_type,
    )
    user.avatar_url = new_url
    db.flush()

    if old_avatar and old_avatar != new_url:
        try:
            storage.delete(old_avatar)
        except Exception:
            pass


@router.post("/avatar", response_model=UserOut)
@limiter.limit(lambda: settings.ratelimit_avatar, key_func=user_or_ip)
def upload_my_avatar(
    request: Request,
    file: UploadFile = File(...),
    current: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _save_user_avatar_from_upload(current, file, db)
    ob = _advance_profile_onboarding(db, current, action="upload_avatar")
    db.commit()
    db.refresh(current)
    return _user_out_with_onboarding_xp(current, ob)


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
@limiter.limit(lambda: settings.ratelimit_signup)
def forgot_password(
    request: Request,
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
):
    from app.services.password_reset import create_reset_token

    user, plain = create_reset_token(db, username=payload.username.strip())
    db.commit()
    token_out: Optional[str] = None
    if user and plain and settings.env != "prod":
        token_out = plain
    return ForgotPasswordResponse(
        message="若该用户名存在，请使用重置链接设置新密码。",
        reset_token=token_out,
    )


@router.post("/reset-password", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_signup)
def reset_password_endpoint(
    request: Request,
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
):
    from app.services.password_reset import reset_password_with_token

    reset_password_with_token(db, token=payload.token, new_password=payload.new_password)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/oauth/wechat/start")
def oauth_wechat_start():
    """微信 OAuth 占位：配置 WECHAT_OAUTH_APP_ID 后实现。"""
    app_id = getattr(settings, "wechat_oauth_app_id", None) or ""
    if not app_id.strip():
        raise HTTPException(
            status.HTTP_501_NOT_IMPLEMENTED,
            "微信登录尚未配置，请使用用户名密码注册",
        )
    raise HTTPException(status.HTTP_501_NOT_IMPLEMENTED, "微信登录即将上线")


@router.post("/wechat/miniprogram/login", response_model=WechatMiniprogramLoginResponse)
@limiter.limit(lambda: settings.ratelimit_login)
def wechat_miniprogram_login(
    request: Request,
    payload: WechatMiniprogramLoginRequest,
    db: Session = Depends(get_db),
):
    """小程序壳 wx.login 后换取一次性 exchange_token，供 WebView 注入 Cookie。"""
    from app.services.wechat_miniprogram_auth import (
        WechatMiniprogramNotConfiguredError,
        login_with_code,
        user_needs_profile,
    )

    try:
        exchange_token, expires_in, user = login_with_code(db, payload.code.strip())
    except WechatMiniprogramNotConfiguredError:
        raise HTTPException(
            status.HTTP_501_NOT_IMPLEMENTED,
            "微信小程序登录尚未配置",
        ) from None

    db.commit()
    log.info("wechat_mp login ok username=%s ip=%s", user.username, client_ip(request))
    return WechatMiniprogramLoginResponse(
        exchange_token=exchange_token,
        expires_in=expires_in,
        needs_profile=user_needs_profile(user),
    )


@router.post("/wechat/miniprogram/bind", response_model=WechatMiniprogramLoginResponse)
@limiter.limit(lambda: settings.ratelimit_login)
def wechat_miniprogram_bind(
    request: Request,
    payload: WechatMiniprogramBindRequest,
    db: Session = Depends(get_db),
):
    """老用户用账号密码绑定当前微信，之后可微信直接登录。"""
    from app.services.wechat_miniprogram_auth import (
        WechatMiniprogramNotConfiguredError,
        bind_existing_user_with_code,
        user_needs_profile,
    )

    ip = client_ip(request)
    username = payload.username.strip()
    locked, remaining = check_locked(ip, username)
    if locked:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"登录失败次数过多，请于 {remaining} 秒后再试",
            headers={"Retry-After": str(remaining)},
        )

    bound = _find_login_user(db, username)
    try:
        exchange_token, expires_in, user = bind_existing_user_with_code(
            db,
            code=payload.code.strip(),
            username=bound.username if bound else username,
            password=payload.password,
        )
    except WechatMiniprogramNotConfiguredError:
        raise HTTPException(
            status.HTTP_501_NOT_IMPLEMENTED,
            "微信小程序登录尚未配置",
        ) from None
    except HTTPException as exc:
        if exc.status_code == status.HTTP_401_UNAUTHORIZED:
            record_failure(ip, username)
        raise

    reset_failures(ip, username)
    db.commit()
    log.info("wechat_mp bind ok username=%s ip=%s", user.username, ip)
    return WechatMiniprogramLoginResponse(
        exchange_token=exchange_token,
        expires_in=expires_in,
        needs_profile=user_needs_profile(user),
    )


@router.post("/wechat/miniprogram/profile", response_model=MpExchangeResponse)
@limiter.limit(lambda: settings.ratelimit_avatar)
def wechat_miniprogram_profile(
    request: Request,
    exchange_token: str = Form(...),
    nickname: Optional[str] = Form(None),
    avatar_url: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
):
    """登录后、进入 WebView 前，用 exchange_token 补全微信头像/昵称（不消耗 token）。"""
    from app.services.wechat_miniprogram_auth import peek_exchange_token_user

    user = peek_exchange_token_user(db, exchange_token)
    cleaned_nickname = _clean_nickname(nickname)
    cleaned_avatar_url = (avatar_url or "").strip() or None
    if cleaned_avatar_url:
        if len(cleaned_avatar_url) > 512 or not cleaned_avatar_url.startswith(("https://", "http://")):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "头像地址无效")
        user.avatar_url = cleaned_avatar_url
    if cleaned_nickname:
        user.nickname = cleaned_nickname
    if file and file.filename:
        _save_user_avatar_from_upload(user, file, db)
    if not cleaned_nickname and not cleaned_avatar_url and not (file and file.filename):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "请至少填写昵称或选择头像")

    db.commit()
    log.info("wechat_mp profile ok username=%s ip=%s", user.username, client_ip(request))
    return MpExchangeResponse(ok=True)


@router.post("/mp/exchange", response_model=MpExchangeResponse)
@limiter.limit(lambda: settings.ratelimit_login)
def mp_exchange(
    request: Request,
    payload: MpExchangeRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    """WebView 首屏用一次性 token 换取 httpOnly JWT Cookie。"""
    from app.services.wechat_miniprogram_auth import (
        consume_exchange_token,
        issue_jwt_for_user,
    )

    user = consume_exchange_token(db, payload.exchange_token)
    db.commit()

    token = issue_jwt_for_user(user)
    _set_auth_cookie(response, token)
    log.info("mp exchange ok username=%s ip=%s", user.username, client_ip(request))
    return MpExchangeResponse(ok=True)
