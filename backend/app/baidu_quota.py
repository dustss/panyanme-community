"""百度地图服务端 API 全局限流（驾车 routematrix、坐标 geoconv 等）。"""
from __future__ import annotations

import logging
import threading
import time
from collections import deque
from datetime import date, datetime, timezone

from app.config import settings

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_qps_timestamps: deque[float] = deque()
_daily_date: date | None = None
_daily_count = 0


def _utc_today() -> date:
    return datetime.now(timezone.utc).date()


def _prune_qps_locked(now: float) -> None:
    window = 1.0
    while _qps_timestamps and now - _qps_timestamps[0] >= window:
        _qps_timestamps.popleft()


def try_consume_baidu_api(cost: int = 1) -> bool:
    """
    尝试占用百度 API 配额（全局 QPS + 日总量）。
    cost：单次 geoconv=1；每个 routematrix 批次=1。
    """
    if cost <= 0:
        return True
    max_qps = settings.baidu_map_global_qps
    daily_max = settings.baidu_map_daily_max_calls
    now = time.monotonic()
    today = _utc_today()

    with _lock:
        global _daily_date, _daily_count
        if _daily_date != today:
            _daily_date = today
            _daily_count = 0

        if _daily_count + cost > daily_max:
            logger.warning(
                "baidu api daily quota exceeded (%s/%s)",
                _daily_count,
                daily_max,
            )
            return False

        _prune_qps_locked(now)
        if len(_qps_timestamps) + cost > max_qps:
            logger.warning(
                "baidu api qps limit (%s/s), pending=%s",
                max_qps,
                cost,
            )
            return False

        for _ in range(cost):
            _qps_timestamps.append(now)
        _daily_count += cost
        return True
