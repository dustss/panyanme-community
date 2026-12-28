"""通用安全中间件：响应头加固 + 请求体大小硬限。"""
from __future__ import annotations

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """给所有响应（含 /uploads 静态文件）补齐基础安全头。"""

    async def dispatch(self, request: Request, call_next):
        response: Response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy",
            "geolocation=(self), microphone=(), camera=()",
        )
        # 用户上传文件名走 UUID hash（content-addressed），文件本身一旦写入就不会再被修改，
        # 改名/替换都会变成新的 URL；因此可以放心走 immutable 长缓存，让浏览器跳过重复请求。
        if request.url.path.startswith("/uploads/"):
            response.headers.setdefault(
                "Cache-Control", "public, max-age=31536000, immutable"
            )
        return response


class BodySizeLimitMiddleware(BaseHTTPMiddleware):
    """非 multipart 请求体超过 max_bytes 直接 413，防止 JSON 炸弹。

    - multipart/form-data 走 FastAPI 的 UploadFile 流式逻辑，由各上传端点自行限制
    - GET / HEAD / OPTIONS 不检查
    """

    def __init__(self, app, max_bytes: int):
        super().__init__(app)
        self.max_bytes = max_bytes

    async def dispatch(self, request: Request, call_next):
        if request.method in {"GET", "HEAD", "OPTIONS"}:
            return await call_next(request)
        ctype = request.headers.get("content-type", "")
        if ctype.startswith("multipart/form-data"):
            return await call_next(request)

        cl = request.headers.get("content-length")
        if cl is not None:
            try:
                if int(cl) > self.max_bytes:
                    return JSONResponse(
                        status_code=413,
                        content={"detail": f"Request body exceeds {self.max_bytes} bytes limit"},
                    )
            except ValueError:
                pass
        return await call_next(request)
