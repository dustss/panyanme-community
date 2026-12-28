"""将百度 POI 城市/地址规范为站内常用简称（与 frontend normalizeCityFromBaidu 一致）。"""
from __future__ import annotations

import re

_CITY_FROM_ADDR_RE = re.compile(r"([\u4e00-\u9fa5]{2,}?)[市县]")


def _strip_city_suffix(s: str) -> str:
    if not s:
        return s
    if s.endswith("市") or s.endswith("县"):
        return s[:-1]
    if s.endswith("州") and len(s) > 1:
        return s[:-1]
    return s


def normalize_city_from_baidu(baidu_city: str, address: str | None = None) -> str:
    raw = (baidu_city or "").strip()
    if raw:
        return _strip_city_suffix(raw)

    addr = (address or "").strip()
    m = _CITY_FROM_ADDR_RE.search(addr)
    if m and m.group(1):
        return _strip_city_suffix(m.group(1))

    return ""
