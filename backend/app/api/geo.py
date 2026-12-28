"""Geo helpers for coarse, non-browser-location defaults."""
from __future__ import annotations

import ipaddress
import json
import time
import urllib.error
import urllib.request
from pathlib import Path as DataPath
from typing import Any
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.ip_city_match import match_city_from_geo
from app.ip_geo_lookup import lookup_ip
from app.ratelimit import client_ip, limiter

router = APIRouter()
_DEFAULT_CITY_CACHE_TTL_SEC = 10 * 60
_REGION_GEO_CACHE_TTL_SEC = 7 * 24 * 60 * 60
_default_city_cache: dict[str, tuple[float, "DefaultCityOut"]] = {}
_region_geo_cache: dict[int, tuple[float, dict[str, Any]]] = {}
_REGION_DATA_DIR = DataPath(__file__).resolve().parents[2] / "data" / "geo" / "regions"
_DATAV_REGION_URLS = (
    "https://geo.datav.aliyun.com/areas_v3/bound/{adcode}_full.json",
    "https://geo.datav.aliyun.com/areas_v3/bound/{adcode}.json",
    "https://geo.datav.aliyun.com/areas_v2/bound/{adcode}_full.json",
    "https://geo.datav.aliyun.com/areas_v2/bound/{adcode}.json",
)


class DefaultCityOut(BaseModel):
    city: Optional[str] = None
    estimated_city: Optional[str] = None
    country_code: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    matched_by: str = "none"
    geo_source: str = "none"


def _parse_region_geojson(body: bytes) -> dict[str, Any]:
    try:
        parsed = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=502, detail="区域地图数据格式异常") from exc

    if not isinstance(parsed, dict) or not isinstance(parsed.get("features"), list):
        raise HTTPException(status_code=502, detail="区域地图数据格式异常")
    return parsed


def _load_local_region_geojson(adcode: int) -> dict[str, Any] | None:
    for name in (f"{adcode}_full.json", f"{adcode}.json"):
        path = _REGION_DATA_DIR / name
        if not path.is_file():
            continue
        try:
            parsed = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            continue
        if isinstance(parsed, dict) and isinstance(parsed.get("features"), list):
            return parsed
    return None


def _is_useful_region_payload(adcode: int, parsed: dict[str, Any]) -> bool:
    features = parsed.get("features")
    if not isinstance(features, list) or not features:
        return False
    if len(features) > 1:
        return True
    props = features[0].get("properties") or {}
    # Province self-outline only — not useful for county/city detail layers.
    if props.get("adcode") == adcode and props.get("level") == "province":
        return False
    return True


def _fetch_remote_region_geojson(adcode: int) -> dict[str, Any] | None:
    headers = {
        "Accept": "application/json,text/plain,*/*",
        "User-Agent": "indoorclimbing-web/0.1",
        "Referer": "https://datav.aliyun.com/",
    }
    for template in _DATAV_REGION_URLS:
        url = template.format(adcode=adcode)
        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=8) as resp:
                body = resp.read()
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                continue
            return None
        except (OSError, urllib.error.URLError):
            return None

        if not body or body[:1] != b"{":
            continue
        try:
            parsed = _parse_region_geojson(body)
        except HTTPException:
            continue
        if _is_useful_region_payload(adcode, parsed):
            return parsed
    return None


def _fetch_region_geojson(adcode: int) -> dict[str, Any]:
    now = time.monotonic()
    cached = _region_geo_cache.get(adcode)
    if cached is not None and cached[0] > now:
        return cached[1]

    parsed = _load_local_region_geojson(adcode)
    if parsed is None:
        parsed = _fetch_remote_region_geojson(adcode)
    if parsed is None:
        raise HTTPException(status_code=502, detail="区域地图数据暂时不可用")

    _region_geo_cache[adcode] = (now + _REGION_GEO_CACHE_TTL_SEC, parsed)
    return parsed


def _public_ip_from_request(request: Request) -> Optional[str]:
    raw = client_ip(request)
    try:
        ip = ipaddress.ip_address(raw)
    except ValueError:
        return None
    if (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    ):
        return None
    return str(ip)


@router.get("/regions/{adcode}")
@limiter.limit(lambda: settings.ratelimit_read, key_func=client_ip)
def region_geojson(
    request: Request,
    adcode: int = Path(..., ge=100000, le=999999),
) -> dict[str, Any]:
    """Proxy DataV administrative GeoJSON through same origin to avoid browser 403/CORS."""
    return _fetch_region_geojson(adcode)


@router.get("/default-city", response_model=DefaultCityOut)
@limiter.limit(lambda: settings.ratelimit_geo, key_func=client_ip)
def default_city(request: Request, db: Session = Depends(get_db)) -> DefaultCityOut:
    """Return a coarse default selectable city from request IP.

    The IP is only used for this request and is not persisted. Browser geolocation is not involved.
    """
    if not settings.ip_geo_enabled:
        return DefaultCityOut()

    ip = _public_ip_from_request(request)
    if not ip:
        return DefaultCityOut()

    now = time.monotonic()
    cached = _default_city_cache.get(ip)
    if cached is not None and cached[0] > now:
        return cached[1].model_copy()

    geo = lookup_ip(ip)
    if geo is None:
        return DefaultCityOut()

    city, matched_by = match_city_from_geo(
        db,
        estimated_city=geo.estimated_city,
        region=geo.region,
        latitude=geo.latitude,
        longitude=geo.longitude,
    )
    out = DefaultCityOut(
        city=city,
        estimated_city=geo.estimated_city or None,
        country_code=geo.country_code or None,
        latitude=geo.latitude,
        longitude=geo.longitude,
        matched_by=matched_by,
        geo_source=geo.source,
    )
    _default_city_cache[ip] = (now + _DEFAULT_CITY_CACHE_TTL_SEC, out)
    return out
