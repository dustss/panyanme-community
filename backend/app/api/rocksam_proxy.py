"""Authenticated proxy to vision_service for browser SAM editor.

Partner key stays on the server (BOULDERING_API_KEY); browsers call /api/rocksam-proxy/*
after login. Public /rocksam/* on Caddy is blocked in production.
"""
from __future__ import annotations

from typing import FrozenSet

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.ratelimit import limiter, user_or_ip
from app.services.site_runtime_settings import effective_image_guard_enabled
from sqlalchemy.orm import Session

router = APIRouter()

_HOP_BY_HOP: FrozenSet[str] = frozenset(
    {
        "connection",
        "keep-alive",
        "proxy-authenticate",
        "proxy-authorization",
        "te",
        "trailers",
        "transfer-encoding",
        "upgrade",
        "host",
        "content-length",
    }
)

_PROXY_TIMEOUT = httpx.Timeout(600.0, connect=15.0)


def _vision_auth_headers(extra: dict[str, str] | None = None) -> dict[str, str]:
    headers = {"User-Agent": "indoorclimbing/0.1 rocksam-proxy"}
    if extra:
        headers.update(extra)
    key = (settings.bouldering_api_key or "").strip()
    if key:
        headers["Authorization"] = f"Bearer {key}"
    return headers


@router.api_route(
    "/rocksam-proxy/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
)
@limiter.limit(lambda: settings.ratelimit_rocksam_proxy, key_func=user_or_ip)
async def proxy_rocksam(
    request: Request,
    path: str,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    base = settings.bouldering_api_base.strip().rstrip("/")
    if not base:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Vision service not configured",
        )

    target = f"{base}/{path.lstrip('/')}"
    if request.url.query:
        target = f"{target}?{request.url.query}"

    forward_headers = _vision_auth_headers()
    guard_on = effective_image_guard_enabled(db)
    forward_headers["X-Image-Guard-Enabled"] = "1" if guard_on else "0"
    content_type = request.headers.get("content-type")
    if content_type:
        forward_headers["Content-Type"] = content_type
    accept = request.headers.get("accept")
    if accept:
        forward_headers["Accept"] = accept

    body = await request.body()

    try:
        async with httpx.AsyncClient(
            timeout=_PROXY_TIMEOUT,
            follow_redirects=False,
        ) as client:
            upstream = await client.request(
                request.method,
                target,
                headers=forward_headers,
                content=body if body else None,
            )
    except httpx.RequestError as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Vision service unavailable",
        ) from exc

    out_headers: dict[str, str] = {}
    for key, value in upstream.headers.items():
        if key.lower() in _HOP_BY_HOP:
            continue
        out_headers[key] = value

    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        headers=out_headers,
        media_type=upstream.headers.get("content-type"),
    )
