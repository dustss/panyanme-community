"""Shared concurrency gate for CPU-heavy vision tasks.

The service runs SAM and CLIP on a small CPU VM. Letting every request enter the
model code at once can make the process unstable, so all heavy paths share a
small bounded queue and fail fast with a readable busy response when saturated.
"""
from __future__ import annotations

import os
import threading
import time
from contextlib import contextmanager
from typing import Iterator

from fastapi import HTTPException


def _env_int(name: str, default: int) -> int:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


VISION_HEAVY_MAX_CONCURRENT = max(1, _env_int("VISION_HEAVY_MAX_CONCURRENT", 1))
VISION_HEAVY_MAX_QUEUE = max(0, _env_int("VISION_HEAVY_MAX_QUEUE", 4))
VISION_HEAVY_QUEUE_TIMEOUT_SEC = max(
    0.1, _env_float("VISION_HEAVY_QUEUE_TIMEOUT_SEC", 8.0)
)
_BUSY_MESSAGE = "视觉识别服务繁忙，请稍后重试。"


class _HeavyGate:
    def __init__(self) -> None:
        self._cond = threading.Condition()
        self._active = 0
        self._queued = 0
        self._rejected = 0

    @contextmanager
    def acquire(self, kind: str) -> Iterator[None]:
        queued = False
        deadline = time.monotonic() + VISION_HEAVY_QUEUE_TIMEOUT_SEC
        with self._cond:
            while self._active >= VISION_HEAVY_MAX_CONCURRENT:
                if not queued:
                    if self._queued >= VISION_HEAVY_MAX_QUEUE:
                        self._rejected += 1
                        raise HTTPException(
                            status_code=503,
                            detail=_BUSY_MESSAGE,
                            headers={"Retry-After": "2"},
                        )
                    self._queued += 1
                    queued = True

                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    if queued:
                        self._queued = max(0, self._queued - 1)
                    self._rejected += 1
                    raise HTTPException(
                        status_code=503,
                        detail=_BUSY_MESSAGE,
                        headers={"Retry-After": "2"},
                    )
                self._cond.wait(timeout=remaining)

            if queued:
                self._queued = max(0, self._queued - 1)
            self._active += 1

        try:
            yield
        finally:
            with self._cond:
                self._active = max(0, self._active - 1)
                self._cond.notify_all()

    def status(self) -> dict[str, int | float]:
        with self._cond:
            return {
                "active": self._active,
                "queued": self._queued,
                "rejected": self._rejected,
                "max_concurrent": VISION_HEAVY_MAX_CONCURRENT,
                "max_queue": VISION_HEAVY_MAX_QUEUE,
                "queue_timeout_sec": VISION_HEAVY_QUEUE_TIMEOUT_SEC,
            }


_gate = _HeavyGate()


def acquire_heavy_slot(kind: str) -> Iterator[None]:
    return _gate.acquire(kind)


def heavy_gate_status() -> dict[str, int | float]:
    return _gate.status()
