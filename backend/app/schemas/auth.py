"""Auth request/response DTOs."""
from typing import Optional

from pydantic import BaseModel, Field, field_validator

from app.schemas.user import UserOut


_FORBIDDEN_NICKNAME_CHARS = {"\x00", "\r", "\n", "\t"}


def _check_no_control_chars(value: str, field: str) -> str:
    if any(c in value for c in _FORBIDDEN_NICKNAME_CHARS):
        raise ValueError(f"{field} 含有不允许的控制字符")
    if any(ord(c) < 0x20 for c in value):
        raise ValueError(f"{field} 含有不允许的控制字符")
    return value


class SignupRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")
    # 密码长度收紧到 8-128，并要求至少包含字母+数字
    password: str = Field(min_length=8, max_length=128)
    nickname: Optional[str] = Field(default=None, min_length=1, max_length=32)

    @field_validator("password")
    @classmethod
    def _password_strength(cls, v: str) -> str:
        has_alpha = any(c.isalpha() for c in v)
        has_digit = any(c.isdigit() for c in v)
        if not (has_alpha and has_digit):
            raise ValueError("密码必须同时包含字母和数字")
        return v

    @field_validator("nickname")
    @classmethod
    def _nickname_clean(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        v = v.strip()
        if not v:
            return None
        return _check_no_control_chars(v, "nickname")


class LoginRequest(BaseModel):
    # 登录端点也加长度上限，避免攻击者塞超长字段消耗 bcrypt 计算
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("username")
    @classmethod
    def _username_strip(cls, v: str) -> str:
        return v.strip()


class AuthResponse(BaseModel):
    user: UserOut


class RouteCreateQuotaOut(BaseModel):
    """与 `POST /api/routes` 创建前配额一致，供新建线路页预先展示。"""

    used_today: int = Field(
        ge=0,
        description="计入角色每日配额的今日已创建条数（UTC）；不含在所管岩馆内的创建",
    )
    daily_limit: Optional[int] = Field(
        default=None,
        description="None 表示当前账号无每日新建上限（管理员或配置为 0）",
    )
    can_create_more: bool
    gym_admin_month_used: Optional[int] = Field(
        default=None,
        description="在所选 gym_id 下、当前用户为岩馆管理员时，本月（UTC）已在该馆创建条数",
    )
    gym_admin_month_limit: Optional[int] = Field(
        default=None,
        description="岩馆管理员在所管岩馆每月上限；未选馆或非管理员时为 null",
    )


class ForgotPasswordRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)


class ForgotPasswordResponse(BaseModel):
    message: str
    reset_token: Optional[str] = Field(
        default=None,
        description="非生产环境可能返回明文 token 便于测试；生产应为 null",
    )


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _password_strength(cls, v: str) -> str:
        has_alpha = any(c.isalpha() for c in v)
        has_digit = any(c.isdigit() for c in v)
        if not (has_alpha and has_digit):
            raise ValueError("新密码必须同时包含字母和数字")
        return v


class DeleteAccountRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _password_strength(cls, v: str) -> str:
        has_alpha = any(c.isalpha() for c in v)
        has_digit = any(c.isdigit() for c in v)
        if not (has_alpha and has_digit):
            raise ValueError("新密码必须同时包含字母和数字")
        return v


class SetPasswordRequest(BaseModel):
    """首次设置密码（微信等无密码注册账号）。"""

    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _password_strength(cls, v: str) -> str:
        has_alpha = any(c.isalpha() for c in v)
        has_digit = any(c.isdigit() for c in v)
        if not (has_alpha and has_digit):
            raise ValueError("密码必须同时包含字母和数字")
        return v


class WechatMiniprogramLoginRequest(BaseModel):
    code: str = Field(min_length=1, max_length=512)


class WechatMiniprogramBindRequest(BaseModel):
    code: str = Field(min_length=1, max_length=512)
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class WechatMiniprogramLoginResponse(BaseModel):
    exchange_token: str
    expires_in: int
    needs_profile: bool = False


class MpExchangeRequest(BaseModel):
    exchange_token: str = Field(min_length=16, max_length=256)


class MpExchangeResponse(BaseModel):
    ok: bool = True
