"""vision_service 视觉评分客户端（同仓库 CLIP 岩壁判别）。

调用 `POST /api/v1/vision/climbing-wall-score`，返回岩壁相关性评分。

全局 `httpx.AsyncClient` + 超时 / 重试 / 熔断器；失败返回 None，由 uploads 返回 503。

调用方：`result = await score_image(thumb_bytes)` → `ScoreResult | None`
（`IMAGE_GUARD_MODE=off` 时不应调用本函数）

另外提供 `verify_wall_session_finalized(session_id)`：当前端在裁切阶段通过
完整 wall_session 校验后，把 session_id 透传给 /uploads/image；主站 backend
用本函数原子消费一次，验证通过即跳过该图的重复 CLIP 评分。
"""

from __future__ import annotations

import asyncio
import logging
import threading
import time
from dataclasses import dataclass
from typing import Optional, Tuple

import httpx

from app.config import settings

log = logging.getLogger("indoorclimbing.vision_client")


@dataclass(frozen=True)
class ScoreResult:
    score: float
    model_version: str
    is_climbing_wall: bool
    threshold_hint: float
    elapsed_ms: int


# ---------------------------------------------------------------------------
# httpx 全局客户端
# ---------------------------------------------------------------------------
# 单例：所有请求共享一条 HTTP/1.1 keep-alive 连接池；rock_sam 用 Caddy + uvicorn
# 不开 HTTP/2，普通 keep-alive 已足够。max_keepalive_connections=10 = 10 路
# 并发上限，多路并发请求会复用空闲连接。
_client_lock = threading.Lock()
_client: Optional[httpx.AsyncClient] = None


def _build_client() -> httpx.AsyncClient:
    timeout = httpx.Timeout(
        timeout=settings.image_guard_timeout_ms / 1000.0,
        connect=min(2.0, settings.image_guard_timeout_ms / 1000.0),
    )
    limits = httpx.Limits(
        max_connections=20,
        max_keepalive_connections=10,
        keepalive_expiry=60.0,
    )
    headers = {"User-Agent": "indoorclimbing/0.1 vision-guard"}
    if settings.bouldering_api_key:
        headers["Authorization"] = f"Bearer {settings.bouldering_api_key.strip()}"
    return httpx.AsyncClient(
        base_url=settings.bouldering_api_base.rstrip("/"),
        timeout=timeout,
        limits=limits,
        headers=headers,
        # 禁用自动重定向：避免被劫持到第三方域名
        follow_redirects=False,
    )


def _get_client() -> httpx.AsyncClient:
    global _client
    if _client is not None:
        return _client
    with _client_lock:
        if _client is None:
            _client = _build_client()
        return _client


async def aclose() -> None:
    """app shutdown 钩子调用，关闭连接池。"""
    global _client
    with _client_lock:
        c, _client = _client, None
    if c is not None:
        try:
            await c.aclose()
        except Exception:  # noqa: BLE001
            pass


# ---------------------------------------------------------------------------
# 熔断器（滚动窗口失败率）
# ---------------------------------------------------------------------------
# 简单实现：维护最近 N 秒内每次调用的成败时间戳；窗口内失败率 > 阈值且样本足够时
# 进入 OPEN 状态，OPEN 期间所有调用立即返回 None；半开探测：每 30 秒放行 1 次。

class _CircuitBreaker:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._events: list[Tuple[float, bool]] = []  # (ts, ok)
        self._open_until: float = 0.0
        self._half_open_inflight: bool = False

    def _trim_locked(self, now: float) -> None:
        cutoff = now - settings.image_guard_circuit_window_sec
        self._events = [e for e in self._events if e[0] >= cutoff]

    def allow(self) -> bool:
        now = time.monotonic()
        with self._lock:
            if now < self._open_until:
                # OPEN：每 30 秒放行 1 次半开探测
                if not self._half_open_inflight and (
                    self._open_until - now
                    < max(0.0, settings.image_guard_circuit_window_sec - 30)
                ):
                    self._half_open_inflight = True
                    return True
                return False
            return True

    def record(self, ok: bool) -> None:
        now = time.monotonic()
        with self._lock:
            self._events.append((now, ok))
            self._trim_locked(now)
            if self._half_open_inflight:
                self._half_open_inflight = False
                if ok:
                    self._open_until = 0.0
                else:
                    self._open_until = (
                        now + settings.image_guard_circuit_window_sec
                    )
                return
            if len(self._events) >= settings.image_guard_circuit_min_samples:
                fail = sum(1 for _, o in self._events if not o)
                if fail / len(self._events) >= settings.image_guard_circuit_fail_rate:
                    self._open_until = (
                        now + settings.image_guard_circuit_window_sec
                    )
                    log.warning(
                        "vision_client circuit OPEN: fail=%d/%d in %ds",
                        fail,
                        len(self._events),
                        settings.image_guard_circuit_window_sec,
                    )

    def state(self) -> dict:
        now = time.monotonic()
        with self._lock:
            self._trim_locked(now)
            samples = len(self._events)
            fails = sum(1 for _, o in self._events if not o)
            return {
                "samples": samples,
                "fails": fails,
                "open": now < self._open_until,
                "open_remaining_sec": max(0.0, self._open_until - now),
            }


_breaker = _CircuitBreaker()


def circuit_state() -> dict:
    return _breaker.state()


async def score_image(image_bytes: bytes) -> Optional[ScoreResult]:
    """对一张图打分；失败（网络 / 熔断 / 4xx）返回 None。"""
    if settings.image_guard_mode == "off":
        return None
    if not settings.bouldering_api_base.strip():
        return None
    if not _breaker.allow():
        log.info("vision_client circuit OPEN, skipping remote call")
        return None

    base_url = settings.bouldering_api_base.rstrip("/")
    url = "/api/v1/vision/climbing-wall-score"
    files = {"file": ("thumb.webp", image_bytes, "image/webp")}
    client = _get_client()

    # 小步重试：网络错误 / 5xx / 429 按 Retry-After 退避。429/繁忙表示上游在保护队列，
    # 不计入熔断失败，避免短时排队把主站直接打到 circuit open。
    for attempt in (1, 2, 3):
        try:
            t0 = time.monotonic()
            resp = await client.post(url, files=files)
            elapsed_ms = int((time.monotonic() - t0) * 1000)
        except (httpx.TimeoutException, httpx.NetworkError, httpx.RemoteProtocolError) as exc:
            log.warning(
                "vision_client attempt %d network error: %r (base=%s)",
                attempt,
                exc,
                base_url,
            )
            if attempt == 2:
                _breaker.record(False)
                return None
            continue

        if 500 <= resp.status_code < 600:
            retry_after_raw = (resp.headers.get("Retry-After") or "").strip()
            sleep_sec = 0.8
            if retry_after_raw:
                try:
                    sleep_sec = float(retry_after_raw)
                except ValueError:
                    sleep_sec = 0.8
            log.warning(
                "vision_client attempt %d 5xx %d %s",
                attempt,
                resp.status_code,
                resp.text[:200],
            )
            if attempt < 3:
                await asyncio.sleep(max(0.2, min(sleep_sec, 2.0)))
                continue
            if retry_after_raw:
                return None
            if attempt == 3:
                _breaker.record(False)
                return None

        if resp.status_code == 429:
            # vision_service 默认按「partner_id:client_ip」做 ~0.5s/请求 的限流；
            # 主站 backend 调用 vision 时 IP 永远是同一个容器，并发上传或紧挨的两次
            # 上传容易撞上限流窗口。给一次极短退避重试，吸收这种瞬态的 429。
            # 单次重试预算 ≤ 700ms，控制在 `_score_with_timeout` 的 wait_for 之内
            # （`image_guard_timeout_ms / 1000 + 0.5s`，默认 3.5s）。
            if attempt < 3:
                retry_after_raw = (resp.headers.get("Retry-After") or "").strip()
                sleep_sec = 0.8
                if retry_after_raw:
                    try:
                        sleep_sec = float(retry_after_raw)
                    except ValueError:
                        sleep_sec = 0.8
                sleep_sec = max(0.2, min(sleep_sec, 2.0))
                log.info(
                    "vision_client 429 from upstream; backoff %.2fs and retry",
                    sleep_sec,
                )
                await asyncio.sleep(sleep_sec)
                continue
            log.info("vision_client 429 from upstream after retry; treating as None")
            return None

        if resp.status_code >= 400:
            # 400 / 401 / 403 / 413 等：消费方姿势错了，不重试
            log.warning(
                "vision_client 4xx %d body=%s",
                resp.status_code,
                resp.text[:200],
            )
            _breaker.record(False)
            return None

        try:
            data = resp.json()
        except ValueError:
            log.warning("vision_client invalid JSON response")
            _breaker.record(False)
            return None

        try:
            score = float(data["score"])
            model_version = str(data.get("model_version") or "unknown")
            threshold_hint = float(
                data.get("threshold_hint") or settings.image_guard_approve_threshold
            )
            is_climbing_wall = bool(
                data.get("is_climbing_wall")
                if "is_climbing_wall" in data
                else score >= settings.image_guard_approve_threshold
            )
            remote_elapsed = int(data.get("elapsed_ms") or 0)
        except (KeyError, TypeError, ValueError) as exc:
            log.warning("vision_client malformed response: %r body=%s", exc, data)
            _breaker.record(False)
            return None

        _breaker.record(True)
        log.info(
            "vision_client OK score=%.3f model=%s upstream_ms=%d total_ms=%d",
            score,
            model_version,
            remote_elapsed,
            elapsed_ms,
        )
        return ScoreResult(
            score=score,
            model_version=model_version,
            is_climbing_wall=is_climbing_wall,
            threshold_hint=threshold_hint,
            elapsed_ms=elapsed_ms,
        )

    return None


# ---------------------------------------------------------------------------
# 已校验上传凭证（wall_session）
# ---------------------------------------------------------------------------
# vision_service 在 `/api/v1/wall_session/{id}/crop` 成功落盘后会把该 session
# 标记为 finalized，并在 ~5 分钟 / 最多 N 次的窗口内允许"消费"。
# 本函数供 `/uploads/image` 在收到前端透传的 `wall_session_id` 时调用，
# 由 vision_service 端原子地校验 + 计数；返回 True 表示主站可直接跳过 CLIP。
# 超时窗口刻意设小（默认 1.5s），避免拖慢 /uploads/image：失败时调用方应
# fallback 到原有的 CLIP 校验路径，不放行未校验图片。
_VERIFY_TIMEOUT_SEC = 1.5


async def verify_wall_session_finalized(session_id: str) -> bool:
    sid = (session_id or "").strip()
    if not sid or not settings.bouldering_api_base.strip():
        return False
    if not _breaker.allow():
        log.info("vision_client circuit OPEN, skipping verify-finalized")
        return False

    client = _get_client()
    url = f"/api/v1/wall_session/{sid}/verify-finalized"
    try:
        resp = await client.post(url, timeout=_VERIFY_TIMEOUT_SEC)
    except (httpx.TimeoutException, httpx.NetworkError, httpx.RemoteProtocolError) as exc:
        log.warning("vision_client verify-finalized network error: %r", exc)
        _breaker.record(False)
        return False

    if 500 <= resp.status_code < 600:
        log.warning(
            "vision_client verify-finalized 5xx %d %s",
            resp.status_code,
            resp.text[:200],
        )
        _breaker.record(False)
        return False
    if resp.status_code >= 400:
        # 401/403 通常意味着 partner key 未带；视为不可信，让调用方走 CLIP 兜底。
        # 不算业务错误，不计入熔断。
        log.info(
            "vision_client verify-finalized 4xx %d body=%s",
            resp.status_code,
            resp.text[:200],
        )
        return False

    try:
        data = resp.json()
    except ValueError:
        log.warning("vision_client verify-finalized invalid JSON")
        return False

    ok = bool(data.get("verified"))
    if ok:
        _breaker.record(True)
        log.info(
            "vision_client verify-finalized OK sid=%s count=%s/%s remaining=%s",
            sid[:8],
            data.get("verify_count"),
            data.get("verify_max"),
            data.get("verify_remaining"),
        )
    else:
        log.info(
            "vision_client verify-finalized rejected sid=%s reason=%s",
            sid[:8],
            data.get("reason"),
        )
    return ok
