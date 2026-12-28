"""附近岩馆驾车算路结果：服务端网格缓存，多用户复用、减少百度调用。"""
from __future__ import annotations

import logging
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

from app.config import settings

logger = logging.getLogger(__name__)

_lock = threading.Lock()
_store: Dict[str, Tuple[float, List[Any]]] = {}
# 同网格并发算路：后续请求等待首请求完成，避免重复占 10s 驾车限流槽
_inflight: Dict[str, Tuple[threading.Event, Optional[Tuple[List[Any], bool]]]] = {}


def _grid_coord(value: float, decimals: int) -> float:
    return round(value, decimals)


def make_nearby_driving_cache_key(
    origin_lat: float,
    origin_lon: float,
    *,
    max_duration_s: int,
) -> str:
    from app.checkin_config import NEARBY_DRIVING_MAX_GYMS

    d = settings.nearby_driving_cache_grid_decimals
    return (
        f"{_grid_coord(origin_lat, d)}:{_grid_coord(origin_lon, d)}:"
        f"{int(max_duration_s)}:{NEARBY_DRIVING_MAX_GYMS}"
    )


def get_cached_nearby_driving_rows(
    origin_lat: float,
    origin_lon: float,
    *,
    max_duration_s: int,
) -> Optional[List[Any]]:
    key = make_nearby_driving_cache_key(
        origin_lat, origin_lon, max_duration_s=max_duration_s
    )
    now = time.monotonic()
    with _lock:
        row = _store.get(key)
        if row is None:
            return None
        expires_at, rows = row
        if now >= expires_at:
            _store.pop(key, None)
            return None
        return list(rows)


def set_cached_nearby_driving_rows(
    origin_lat: float,
    origin_lon: float,
    *,
    max_duration_s: int,
    rows: List[Any],
) -> None:
    key = make_nearby_driving_cache_key(
        origin_lat, origin_lon, max_duration_s=max_duration_s
    )
    expires_at = time.monotonic() + settings.nearby_driving_cache_ttl_sec
    with _lock:
        _store[key] = (expires_at, list(rows))
    logger.info("nearby driving cache set key=%s items=%s", key, len(rows))


def begin_nearby_driving_inflight(cache_key: str) -> Tuple[bool, threading.Event]:
    """返回 (is_leader, event)。非 leader 应在 event 上等待后读取缓存或 inflight 结果。"""
    with _lock:
        row = _inflight.get(cache_key)
        if row is not None:
            return False, row[0]
        event = threading.Event()
        _inflight[cache_key] = (event, None)
        return True, event


def complete_nearby_driving_inflight(
    cache_key: str,
    result: Tuple[List[Any], bool],
) -> None:
    with _lock:
        row = _inflight.get(cache_key)
        if row is None:
            return
        _inflight[cache_key] = (row[0], result)
        row[0].set()


def clear_nearby_driving_inflight(cache_key: str) -> None:
    with _lock:
        _inflight.pop(cache_key, None)


def wait_nearby_driving_inflight(
    cache_key: str,
    event: threading.Event,
    *,
    timeout_sec: float = 30.0,
) -> Optional[Tuple[List[Any], bool]]:
    event.wait(timeout=timeout_sec)
    with _lock:
        row = _inflight.get(cache_key)
        if row is not None and row[1] is not None:
            rows, driving_ok = row[1]
            return list(rows), driving_ok
    return None
