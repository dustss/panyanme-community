"""速率限制配置（基于 slowapi）。

- 默认基于客户端 IP 限流；当部署在反向代理/负载均衡之后，会自动从
  X-Forwarded-For / X-Real-IP 取首个 IP，避免被代理 IP 整体打到一个桶里。
- 默认存储为进程内存（适合单实例 MVP）；多实例部署时可将
  RATELIMIT_STORAGE_URI 改为 redis://... 即可平滑切到 Redis。
"""
from __future__ import annotations

from typing import Optional

from fastapi import Request
from limits import parse as parse_rate_limit
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from slowapi.wrappers import Limit

from app.config import settings

NEARBY_DRIVING_LIMIT_SCOPE = "nearby_gyms_driving"


def client_ip(request: Request) -> str:
    """提取真实客户端 IP，兼容 Nginx/Cloudflare 等常见反向代理头。"""
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        # 取最左侧的客户端 IP，丢弃中间代理链
        first = fwd.split(",")[0].strip()
        if first:
            return first
    real = request.headers.get("x-real-ip")
    if real and real.strip():
        return real.strip()
    return get_remote_address(request)


def user_or_ip(request: Request) -> str:
    """对登录态接口：优先按用户 id 限流，否则回落到 IP。"""
    user_id: Optional[str] = getattr(request.state, "user_id", None)
    if user_id:
        return f"user:{user_id}"
    return f"ip:{client_ip(request)}"


# headers_enabled=False：不强制每个端点都注入 Response 参数；限速逻辑保持启用。
# 真正被拒绝的请求仍然会返回 429 + Retry-After 头（由 _rate_limit_exceeded_handler 提供）。
limiter = Limiter(
    key_func=client_ip,
    storage_uri=settings.ratelimit_storage_uri,
    headers_enabled=False,
    strategy="fixed-window",
)


def enforce_nearby_driving_limit(request: Request) -> None:
    """驾车批量算路：每用户/IP 在配置窗口内仅允许一次（默认 10 秒）。"""
    limit_item = parse_rate_limit(settings.ratelimit_nearby_driving)
    limit_key = user_or_ip(request)
    args = [limit_key, NEARBY_DRIVING_LIMIT_SCOPE]
    prefix = getattr(limiter, "_key_prefix", None)
    if prefix:
        args = [prefix, *args]
    if not limiter.limiter.hit(limit_item, *args):
        request.state.view_rate_limit = (limit_item, args)
        raise RateLimitExceeded(
            Limit(
                limit_item,
                user_or_ip,
                NEARBY_DRIVING_LIMIT_SCOPE,
                False,
                None,
                "驾车路线查询过于频繁，请稍后再试",
                None,
                1,
                True,
            )
        )
