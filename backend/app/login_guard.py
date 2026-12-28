"""登录失败计数 + 临时锁定（防暴力撞库）。

- 滑动窗口：默认 15 分钟内
- 同 IP 失败 >= 10 次 -> 锁定到最早一次失败滑出窗口
- 同账号失败 >= 5 次 -> 锁定到最早一次失败滑出窗口
- 单实例进程内内存实现；多实例需要换 Redis（接口保持不变即可替换）
"""
from __future__ import annotations

import threading
import time
from collections import defaultdict
from typing import List, Tuple


WINDOW_SECONDS = 15 * 60  # 15 分钟滑动窗口
MAX_FAILURES_PER_IP = 10
MAX_FAILURES_PER_USER = 5

_LOCK = threading.Lock()
_failures: dict[str, List[float]] = defaultdict(list)


def _trim(key: str, now: float) -> List[float]:
    ts = [t for t in _failures.get(key, []) if now - t < WINDOW_SECONDS]
    if ts:
        _failures[key] = ts
    else:
        _failures.pop(key, None)
    return ts


def _check(key: str, threshold: int, now: float) -> int:
    """返回剩余锁定秒数；0 表示未锁定。"""
    ts = _trim(key, now)
    if len(ts) >= threshold:
        # 锁定持续到「窗口里最早一次失败」自然滑出窗口
        remaining = int(ts[-threshold] + WINDOW_SECONDS - now)
        return max(remaining, 1)
    return 0


def check_locked(ip: str, username: str) -> Tuple[bool, int]:
    """返回 (是否锁定, 剩余秒数)。"""
    now = time.time()
    uname = (username or "").strip().lower()
    with _LOCK:
        ip_remaining = _check(f"ip:{ip}", MAX_FAILURES_PER_IP, now)
        user_remaining = _check(f"user:{uname}", MAX_FAILURES_PER_USER, now)
    remaining = max(ip_remaining, user_remaining)
    return (remaining > 0, remaining)


def record_failure(ip: str, username: str) -> None:
    now = time.time()
    uname = (username or "").strip().lower()
    with _LOCK:
        _failures[f"ip:{ip}"].append(now)
        _failures[f"user:{uname}"].append(now)
        _trim(f"ip:{ip}", now)
        _trim(f"user:{uname}", now)


def reset(ip: str, username: str) -> None:
    """登录成功后清空对应桶，避免误锁。"""
    uname = (username or "").strip().lower()
    with _LOCK:
        _failures.pop(f"ip:{ip}", None)
        _failures.pop(f"user:{uname}", None)
