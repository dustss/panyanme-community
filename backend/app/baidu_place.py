"""百度地图地点检索 Place API v2（服务端 / 脚本批量拉取岩馆 POI）。"""
from __future__ import annotations

import json
import logging
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, List, Optional

from app.baidu_quota import try_consume_baidu_api
from app.config import settings

logger = logging.getLogger(__name__)

_PLACE_SEARCH_URL = "https://api.map.baidu.com/place/v2/search"
_DEFAULT_PAGE_SIZE = 20
_DEFAULT_TIMEOUT_S = 12.0


@dataclass(frozen=True)
class BaiduPlacePoi:
    uid: str
    name: str
    address: str
    city: str
    province: str
    area: str
    latitude: float
    longitude: float
    tag: str


def _fetch_json(url: str, *, timeout_s: float) -> dict[str, Any]:
    req = urllib.request.Request(url, headers={"User-Agent": "indoorclimbing-web/0.1"})
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:
        body = resp.read(512 * 1024)
    return json.loads(body.decode("utf-8"))


def _parse_poi_row(row: dict[str, Any]) -> Optional[BaiduPlacePoi]:
    if not isinstance(row, dict):
        return None
    uid = str(row.get("uid") or "").strip()
    name = str(row.get("name") or "").strip()
    if not uid or not name:
        return None
    loc = row.get("location")
    if not isinstance(loc, dict):
        return None
    try:
        lat = float(loc["lat"])
        lng = float(loc["lng"])
    except (KeyError, TypeError, ValueError):
        return None
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None
    return BaiduPlacePoi(
        uid=uid,
        name=name,
        address=str(row.get("address") or "").strip(),
        city=str(row.get("city") or "").strip(),
        province=str(row.get("province") or "").strip(),
        area=str(row.get("area") or "").strip(),
        latitude=lat,
        longitude=lng,
        tag=str(row.get("tag") or "").strip(),
    )


def parse_place_search_response(data: dict[str, Any]) -> tuple[List[BaiduPlacePoi], int]:
    """返回 (pois, total)。"""
    if data.get("status") != 0:
        return [], 0
    total = int(data.get("total") or 0)
    rows = data.get("results")
    if not isinstance(rows, list):
        return [], total
    pois: List[BaiduPlacePoi] = []
    for row in rows:
        poi = _parse_poi_row(row)
        if poi is not None:
            pois.append(poi)
    return pois, total


def place_search_region(
    query: str,
    region: str,
    *,
    page_num: int = 0,
    page_size: int = _DEFAULT_PAGE_SIZE,
    city_limit: bool = True,
    ak: str | None = None,
    consume_quota: bool = True,
) -> tuple[List[BaiduPlacePoi], int, Optional[str]]:
    """
    行政区划区域检索。返回 (pois, total, error_message)。
    error_message 非空表示 API 失败或配额用尽。
    """
    key = (ak or settings.baidu_map_server_ak).strip()
    if not key:
        return [], 0, "未配置 BAIDU_MAP_SERVER_AK"
    q = query.strip()
    reg = region.strip()
    if not q or not reg:
        return [], 0, "query/region 不能为空"

    if consume_quota and not try_consume_baidu_api(1):
        return [], 0, "百度 API 配额不足（QPS 或日限额）"

    params = {
        "query": q,
        "region": reg,
        "output": "json",
        "scope": "1",
        "page_size": str(min(max(page_size, 1), 20)),
        "page_num": str(max(page_num, 0)),
        "city_limit": "true" if city_limit else "false",
        "ak": key,
    }
    url = _PLACE_SEARCH_URL + "?" + urllib.parse.urlencode(params)
    try:
        data = _fetch_json(url, timeout_s=_DEFAULT_TIMEOUT_S)
    except Exception as exc:
        logger.warning("baidu place search failed: %s", exc)
        return [], 0, f"请求失败: {exc}"

    status = data.get("status")
    if status != 0:
        msg = str(data.get("message") or data.get("msg") or status)
        return [], 0, f"百度 API status={status} {msg}"

    pois, total = parse_place_search_response(data)
    return pois, total, None


def place_search_region_all_pages(
    query: str,
    region: str,
    *,
    max_pages: int = 5,
    page_size: int = _DEFAULT_PAGE_SIZE,
    city_limit: bool = True,
    ak: str | None = None,
) -> tuple[List[BaiduPlacePoi], Optional[str]]:
    """分页拉取同一 query+region，最多 max_pages 页。"""
    all_pois: List[BaiduPlacePoi] = []
    total_reported = 0
    for page in range(max_pages):
        pois, total, err = place_search_region(
            query,
            region,
            page_num=page,
            page_size=page_size,
            city_limit=city_limit,
            ak=ak,
        )
        if err:
            return all_pois, err
        if page == 0:
            total_reported = total
        if not pois:
            break
        all_pois.extend(pois)
        if len(all_pois) >= total_reported:
            break
        if len(pois) < page_size:
            break
    return all_pois, None
