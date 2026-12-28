"""FastAPI application entrypoint. Mounts API routers + serves uploaded files."""
from __future__ import annotations

import asyncio
import logging
import mimetypes
from contextlib import suppress
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app import image_webp, vision_client
from app.api import (
    admin,
    auth,
    beta_media,
    beta_square,
    analytics,
    brain_climbing,
    checkins,
    city_presence,
    climbing_plans,
    feedback,
    geo,
    guestbook,
    growth,
    gym_challenges,
    gyms,
    interactions,
    notifications,
    og,
    routes,
    rocksam_proxy,
    seo,
    site_updates,
    public_settings,
    uploads,
    users,
)
from app.jobs.climbing_plan import run_climbing_plan_jobs_once
from app.jobs.route_retire import run_auto_retire_job_once
from app.config import settings
from app.db import engine
from app.middleware import BodySizeLimitMiddleware, SecurityHeadersMiddleware
from app.ratelimit import limiter

image_webp.ensure_heif_opener_registered()
mimetypes.add_type("image/webp", ".webp")


logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("indoorclimbing")


app = FastAPI(
    title="Indoor Climbing Routes API",
    description="MVP backend for the indoor climbing routes site (see docs/需求说明书.md).",
    version="0.1.0",
)

# ---------- 速率限制 ----------
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# ---------- 安全中间件 ----------
# 注意：Starlette 中间件顺序是「先注册的在最外层」。我们希望响应头与 body 限制
# 在最外层先生效，TrustedHost / CORS 在内部按顺序处理。
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_json_body_bytes)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.trusted_hosts_list)

# CORS：生产请把 ALLOWED_ORIGINS 收敛为真实前端域名
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "Accept", "Origin", "X-Requested-With"],
    max_age=600,
)

# ---------- 静态文件 ----------
uploads_root = Path(settings.storage_local_root).resolve()
uploads_root.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(uploads_root)), name="uploads")


@app.get("/health")
def health() -> dict:
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}


# ---------- 业务路由 ----------
app.include_router(auth.router, prefix="/api/auth", tags=["auth"])
app.include_router(geo.router, prefix="/api/geo", tags=["geo"])
app.include_router(gyms.router, prefix="/api/gyms", tags=["gyms"])
app.include_router(routes.router, prefix="/api/routes", tags=["routes"])
app.include_router(interactions.router, prefix="/api", tags=["interactions"])
app.include_router(beta_media.router, prefix="/api/beta-media", tags=["beta-media"])
app.include_router(beta_square.router, prefix="/api", tags=["beta-square"])
app.include_router(brain_climbing.router, prefix="/api", tags=["brain-climbing"])
app.include_router(analytics.router, prefix="/api", tags=["analytics"])
app.include_router(uploads.router, prefix="/api/uploads", tags=["uploads"])
app.include_router(rocksam_proxy.router, prefix="/api", tags=["rocksam-proxy"])
app.include_router(feedback.router, prefix="/api", tags=["feedback"])
app.include_router(guestbook.router, prefix="/api", tags=["guestbook"])
app.include_router(admin.router, prefix="/api/admin", tags=["admin"])
app.include_router(users.router, prefix="/api/users", tags=["users"])
app.include_router(checkins.router, prefix="/api/me", tags=["checkins"])
app.include_router(growth.router, prefix="/api", tags=["growth"])
app.include_router(gym_challenges.router, prefix="/api", tags=["gym-challenges"])
app.include_router(climbing_plans.router, prefix="/api", tags=["climbing-plans"])
app.include_router(city_presence.router, prefix="/api", tags=["city-presence"])
app.include_router(notifications.router, prefix="/api", tags=["notifications"])
app.include_router(site_updates.router, prefix="/api", tags=["site-updates"])
app.include_router(public_settings.router, prefix="/api/public", tags=["public"])
app.include_router(site_updates.admin_router, prefix="/api/admin", tags=["admin"])
app.include_router(og.router, prefix="/api/og", tags=["og"])
app.include_router(seo.router, tags=["seo"])

_daily_route_retire_task: asyncio.Task | None = None
_climbing_plan_reminder_task: asyncio.Task | None = None


async def _daily_route_retire_loop() -> None:
    """每日任务：攀爬计划提醒/过期；自动按年龄下架已停用（改为事件驱动换线）。

    历史 `auto_retire_expired_routes` 按 created_at + 岩馆换线周期一刀切，
    会把仍可脑攀的内容从默认浏览里静默清掉。现改为馆长/管理员手动 batch-status
    或真实换线事件才改 ``retired``（归档可见，进博物馆/题库）。
    """
    log.info("Daily auto-retire by age DISABLED; use manual/batch status for archive")
    expired, reminded = run_climbing_plan_jobs_once()
    log.info("Climbing plan jobs initial run expired=%s reminded=%s", expired, reminded)

    while True:
        now = datetime.now().astimezone()
        next_run = now.replace(hour=3, minute=0, second=0, microsecond=0)
        if next_run <= now:
            next_run = next_run + timedelta(days=1)
        await asyncio.sleep((next_run - now).total_seconds())
        expired, reminded = run_climbing_plan_jobs_once()
        log.info("Climbing plan jobs scheduled run expired=%s reminded=%s", expired, reminded)


async def _climbing_plan_reminder_loop() -> None:
    """每 15 分钟检查即将开始的攀爬计划提醒。"""
    while True:
        await asyncio.sleep(15 * 60)
        try:
            expired, reminded = run_climbing_plan_jobs_once()
            if expired or reminded:
                log.info(
                    "Climbing plan periodic run expired=%s reminded=%s",
                    expired,
                    reminded,
                )
        except Exception as e:
            log.warning("Climbing plan periodic job failed: %s", e)


@app.on_event("startup")
def _startup_seed() -> None:
    """Optionally run idempotent seed on startup (dev convenience)."""
    log.info(
        "Starting in env=%s, cookie_secure=%s, image_guard=%s",
        settings.env,
        settings.effective_cookie_secure,
        settings.image_guard_mode,
    )
    global _daily_route_retire_task, _climbing_plan_reminder_task
    if settings.auto_seed:
        if settings.env == "prod":
            log.warning("AUTO_SEED is true in prod env — skipping for safety. Set AUTO_SEED=false explicitly.")
        else:
            try:
                from app.seed import run_seed_if_empty
                run_seed_if_empty()
            except Exception as e:
                log.warning("Auto-seed skipped: %s", e)

    _daily_route_retire_task = asyncio.create_task(_daily_route_retire_loop())
    _climbing_plan_reminder_task = asyncio.create_task(_climbing_plan_reminder_loop())


@app.on_event("shutdown")
async def _shutdown_vision_client() -> None:
    global _daily_route_retire_task, _climbing_plan_reminder_task
    if _daily_route_retire_task is not None:
        _daily_route_retire_task.cancel()
        with suppress(asyncio.CancelledError):
            await _daily_route_retire_task
        _daily_route_retire_task = None
    if _climbing_plan_reminder_task is not None:
        _climbing_plan_reminder_task.cancel()
        with suppress(asyncio.CancelledError):
            await _climbing_plan_reminder_task
        _climbing_plan_reminder_task = None
    await vision_client.aclose()
