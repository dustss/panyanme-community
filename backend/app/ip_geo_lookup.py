"""IP 粗定位：优先离线 ip2region（国内市级更准），回退可配置 HTTP 服务。"""
from __future__ import annotations

import json
import logging
import threading
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

from app.config import settings
from app.gym_city_province import normalize_province_hint

logger = logging.getLogger(__name__)

_ip2region_lock = threading.Lock()
_ip2region_searcher = None
_ip2region_failed = False


@dataclass(frozen=True)
class IpGeoResult:
    estimated_city: str = ""
    region: str = ""
    country_code: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    source: str = "none"


def _normalize_city_name(city: str) -> list[str]:
    c = city.strip()
    if not c:
        return []
    variants = [c]
    for suffix in ("市", "县"):
        if c.endswith(suffix):
            variants.append(c[: -len(suffix)])
    return list(dict.fromkeys(variants))


def _resolve_xdb_path() -> Optional[Path]:
    raw = settings.ip2region_xdb_path.strip()
    if raw:
        p = Path(raw)
        return p if p.is_file() else None
    default = Path(__file__).resolve().parent.parent / "data" / "ip2region_v4.xdb"
    return default if default.is_file() else None


def _get_ip2region_searcher():
    global _ip2region_searcher, _ip2region_failed
    if _ip2region_failed:
        return None
    if _ip2region_searcher is not None:
        return _ip2region_searcher
    xdb = _resolve_xdb_path()
    if xdb is None:
        return None
    with _ip2region_lock:
        if _ip2region_searcher is not None:
            return _ip2region_searcher
        if _ip2region_failed:
            return None
        try:
            import ip2region.searcher as xdb_searcher
            import ip2region.util as xdb_util

            xdb_util.verify_from_file(str(xdb))
            _ip2region_searcher = xdb_searcher.new_with_file_only(xdb_util.IPv4, str(xdb))
        except Exception as exc:  # noqa: BLE001 — optional dependency
            logger.warning("ip2region init failed: %s", exc)
            _ip2region_failed = True
            return None
    return _ip2region_searcher


def _parse_ip2region_line(line: str) -> IpGeoResult:
    parts = [p.strip() for p in line.split("|")]
    while len(parts) < 5:
        parts.append("")
    _country, province, city_raw, _isp, country_code = parts[:5]
    city = city_raw
    for v in _normalize_city_name(city_raw):
        if v:
            city = v
    if city.endswith("市"):
        city = city[:-1]
    province_norm = normalize_province_hint(province) or province
    return IpGeoResult(
        estimated_city=city,
        region=province_norm,
        country_code=country_code or "",
        source="ip2region",
    )


def _lookup_ip2region(ip: str) -> Optional[IpGeoResult]:
    if settings.ip_geo_provider == "http":
        return None
    searcher = _get_ip2region_searcher()
    if searcher is None:
        return None
    try:
        line = searcher.search(ip)
    except Exception as exc:  # noqa: BLE001
        logger.debug("ip2region search failed for %s: %s", ip, exc)
        return None
    if not line:
        return None
    return _parse_ip2region_line(line)


def parse_baidu_ip_location_payload(data: dict[str, Any]) -> Optional[IpGeoResult]:
    """解析百度普通 IP 定位 API JSON（status=0 为成功）。"""
    try:
        status = int(data.get("status", -1))
    except (TypeError, ValueError):
        return None
    if status != 0:
        return None

    content = data.get("content")
    if not isinstance(content, dict):
        return None
    detail = content.get("address_detail")
    if not isinstance(detail, dict):
        detail = {}

    province = str(detail.get("province") or "").strip()
    city_raw = str(detail.get("city") or "").strip()
    city = city_raw
    for v in _normalize_city_name(city_raw):
        if v:
            city = v
    if city.endswith("市"):
        city = city[:-1]

    latitude: Optional[float] = None
    longitude: Optional[float] = None
    point = content.get("point")
    if isinstance(point, dict):
        try:
            # 百度：x=经度，y=纬度（bd09ll / gcj02 下同）
            if point.get("x") not in (None, ""):
                longitude = float(point["x"])
            if point.get("y") not in (None, ""):
                latitude = float(point["y"])
        except (TypeError, ValueError):
            latitude = None
            longitude = None

    if not city and not province:
        return None

    return IpGeoResult(
        estimated_city=city,
        region=normalize_province_hint(province) or province,
        country_code="CN",
        latitude=latitude,
        longitude=longitude,
        source="baidu",
    )


def _lookup_baidu(ip: str) -> Optional[IpGeoResult]:
    ak = settings.baidu_map_server_ak.strip()
    if not ak:
        return None
    params = {
        "ip": ip,
        "ak": ak,
        "coor": settings.baidu_ip_geo_coor.strip() or "bd09ll",
    }
    url = "https://api.map.baidu.com/location/ip?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "indoorclimbing-web/0.1"})
    with urllib.request.urlopen(req, timeout=settings.ip_geo_timeout_ms / 1000) as resp:
        body = resp.read(32 * 1024)
    data = json.loads(body.decode("utf-8"))
    parsed = parse_baidu_ip_location_payload(data)
    if parsed is None:
        logger.info(
            "baidu ip geo non-success for %s: status=%s",
            ip,
            data.get("status"),
        )
    return parsed


def _lookup_http(ip: str) -> Optional[IpGeoResult]:
    if settings.ip_geo_provider == "ip2region":
        return None
    url = settings.ip_geo_url_template.format(ip=ip)
    req = urllib.request.Request(url, headers={"User-Agent": "indoorclimbing-web/0.1"})
    with urllib.request.urlopen(req, timeout=settings.ip_geo_timeout_ms / 1000) as resp:
        body = resp.read(16 * 1024)
    data = json.loads(body.decode("utf-8"))
    if data.get("success") is False:
        return None
    estimated_city = str(data.get("city") or "").strip()
    region_raw = str(data.get("region") or "").strip()
    country_code = str(data.get("country_code") or data.get("country") or "").strip()
    lat_raw = data.get("latitude")
    lon_raw = data.get("longitude")
    try:
        latitude = float(lat_raw) if lat_raw is not None else None
        longitude = float(lon_raw) if lon_raw is not None else None
    except (TypeError, ValueError):
        latitude = None
        longitude = None
    return IpGeoResult(
        estimated_city=estimated_city,
        region=normalize_province_hint(region_raw) or region_raw,
        country_code=country_code,
        latitude=latitude,
        longitude=longitude,
        source="http",
    )


def _lookup_legacy(ip: str) -> Optional[IpGeoResult]:
    """ip2region + 可配置 HTTP（ipwho 等）回退链。"""
    ip2 = _lookup_ip2region(ip)
    http: Optional[IpGeoResult] = None
    if settings.ip_geo_provider != "ip2region":
        try:
            http = _lookup_http(ip)
        except (OSError, ValueError, urllib.error.URLError) as exc:
            logger.debug("http ip geo failed for %s: %s", ip, exc)

    if ip2 is None and http is None:
        return None
    if ip2 is None:
        return http
    if http is None:
        return ip2

    return IpGeoResult(
        estimated_city=ip2.estimated_city or http.estimated_city,
        region=ip2.region or http.region,
        country_code=ip2.country_code or http.country_code,
        latitude=http.latitude if http.latitude is not None else ip2.latitude,
        longitude=http.longitude if http.longitude is not None else ip2.longitude,
        source="ip2region+http",
    )


def lookup_ip(ip: str) -> Optional[IpGeoResult]:
    provider = settings.ip_geo_provider.strip().lower() or "auto"

    if provider in ("baidu", "auto") and settings.baidu_map_server_ak.strip():
        try:
            baidu = _lookup_baidu(ip)
        except (OSError, ValueError, urllib.error.URLError) as exc:
            logger.warning("baidu ip geo failed for %s: %s", ip, exc)
            baidu = None
        if baidu is not None:
            return baidu
        if provider == "baidu":
            return None

    if provider == "http":
        try:
            return _lookup_http(ip)
        except (OSError, ValueError, urllib.error.URLError):
            return None
    if provider == "ip2region":
        return _lookup_ip2region(ip)

    return _lookup_legacy(ip)
