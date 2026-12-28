"""岩馆批量导入：百度 POI 过滤、去重、CSV 读写与入库。"""
from __future__ import annotations

import csv
import json
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any, Iterable, List, Optional, Sequence

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.baidu_place import BaiduPlacePoi, place_search_region_all_pages
from app.gym_allowed_cities import GYM_CITIES_BY_PROVINCE
from app.gym_city_normalize import normalize_city_from_baidu
from app.models import Gym, User
from app.services.gym_uniqueness import normalize_gym_coords, normalize_gym_name

CSV_COLUMNS = [
    "selected",
    "filter_status",
    "filter_reason",
    "baidu_uid",
    "name",
    "city",
    "province",
    "area",
    "address",
    "latitude",
    "longitude",
    "tag",
    "search_query",
    "search_region",
]

_POSITIVE_KEYWORDS = (
    "攀岩",
    "抱石",
    "岩馆",
    "攀石",
    "climbing",
    "boulder",
    "岩时",
    "岩舞",
    "香蕉",
    "浩岩",
    "锋崖",
    "顽攀",
    "首攀",
    "岩邦",
    "攀岩馆",
    "抱石馆",
)

_NEGATIVE_KEYWORDS = (
    "户外拓展",
    "拓展训练",
    "亲子乐园",
    "游乐场",
    "儿童乐园",
    "主题公园",
    "风景区",
    "旅游度假",
    "拓展基地",
    "露营",
    "茶馆",
    "奇石馆",
    "文化馆",
    "麻将馆",
    "茶艺馆",
)


@dataclass
class GymImportRow:
    selected: str
    filter_status: str
    filter_reason: str
    baidu_uid: str
    name: str
    city: str
    province: str
    area: str
    address: str
    latitude: str
    longitude: str
    tag: str
    search_query: str
    search_region: str

    def to_csv_dict(self) -> dict[str, str]:
        return {k: getattr(self, k) for k in CSV_COLUMNS}


def all_seed_cities() -> List[str]:
    cities: List[str] = []
    for _, city_list in GYM_CITIES_BY_PROVINCE:
        cities.extend(city_list)
    return cities


def classify_poi(name: str, address: str, tag: str, query: str) -> tuple[str, str]:
    text = f"{name} {address} {tag}".lower()
    name_lower = name.lower()
    for neg in _NEGATIVE_KEYWORDS:
        if neg in text:
            return "reject", f"含排除词:{neg}"
    for pos in _POSITIVE_KEYWORDS:
        if pos.lower() in name_lower or pos in name:
            return "pass", f"含关键词:{pos}"
    if query in ("攀岩馆", "抱石馆", "岩馆"):
        if query == "岩馆" and not any(
            k in name for k in ("攀岩", "抱石", "攀石", "Climbing", "Boulder", "岩时", "岩舞")
        ):
            return "reject", f"检索词:{query}，名称似非攀岩场馆"
        return "review", f"检索词:{query}，名称未命中关键词"
    return "review", "未命中关键词"


def _default_selected(status: str) -> str:
    if status == "pass":
        return "yes"
    if status == "reject":
        return "no"
    return "no"


def poi_to_import_row(
    poi: BaiduPlacePoi,
    *,
    search_query: str,
    search_region: str,
) -> GymImportRow:
    city = normalize_city_from_baidu(poi.city, poi.address)
    status, reason = classify_poi(poi.name, poi.address, poi.tag, search_query)
    lat, lon = normalize_gym_coords(
        Decimal(str(poi.latitude)), Decimal(str(poi.longitude))
    )
    return GymImportRow(
        selected=_default_selected(status),
        filter_status=status,
        filter_reason=reason,
        baidu_uid=poi.uid,
        name=normalize_gym_name(poi.name),
        city=city,
        province=poi.province,
        area=poi.area,
        address=poi.address,
        latitude=str(lat),
        longitude=str(lon),
        tag=poi.tag,
        search_query=search_query,
        search_region=search_region,
    )


def dedupe_import_rows(rows: List[GymImportRow]) -> List[GymImportRow]:
    by_uid: dict[str, GymImportRow] = {}
    by_coord: dict[str, GymImportRow] = {}
    out: List[GymImportRow] = []
    for row in rows:
        uid = row.baidu_uid.strip()
        coord_key = f"{row.latitude}:{row.longitude}"
        if uid and uid in by_uid:
            continue
        if coord_key in by_coord:
            continue
        if uid:
            by_uid[uid] = row
        by_coord[coord_key] = row
        out.append(row)
    return out


def fetch_baidu_gym_rows(
    cities: Sequence[str],
    queries: Sequence[str],
    *,
    max_pages: int = 5,
    ak: str | None = None,
    progress: Optional[Any] = None,
    select_all_except_reject: bool = False,
) -> tuple[List[GymImportRow], List[str]]:
    """从百度拉取并合并去重。progress 可调用 progress(msg) 打日志。"""
    raw_rows: List[GymImportRow] = []
    errors: List[str] = []
    for city in cities:
        for query in queries:
            if progress:
                progress(f"检索 {city} / {query} …")
            pois, err = place_search_region_all_pages(
                query,
                city,
                max_pages=max_pages,
                ak=ak,
            )
            if err:
                errors.append(f"{city}/{query}: {err}")
                if "未配置" in err or "配额" in err:
                    return dedupe_import_rows(raw_rows), errors
                continue
            for poi in pois:
                raw_rows.append(
                    poi_to_import_row(
                        poi,
                        search_query=query,
                        search_region=city,
                    )
                )
            if progress:
                progress(f"  → {len(pois)} 条（累计 raw {len(raw_rows)}）")
    rows = dedupe_import_rows(raw_rows)
    if select_all_except_reject:
        rows = [
            GymImportRow(
                **{
                    **r.to_csv_dict(),
                    "selected": "no" if r.filter_status == "reject" else "yes",
                }
            )
            for r in rows
        ]
    return rows, errors


def write_import_csv(path: Path, rows: Sequence[GymImportRow]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=CSV_COLUMNS)
        writer.writeheader()
        for row in rows:
            writer.writerow(row.to_csv_dict())


def write_import_json_meta(path: Path, meta: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")


def read_import_csv(path: Path) -> List[GymImportRow]:
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        rows: List[GymImportRow] = []
        for raw in reader:
            data = {k: str(raw.get(k) or "").strip() for k in CSV_COLUMNS}
            rows.append(GymImportRow(**data))
        return rows


def rows_selected_for_apply(
    rows: Sequence[GymImportRow],
    *,
    only_pass: bool = False,
) -> List[GymImportRow]:
    selected = [r for r in rows if r.selected.strip().lower() in ("yes", "y", "1", "true")]
    if only_pass:
        return [r for r in selected if r.filter_status == "pass"]
    return selected


def _gym_exists(db: Session, name: str, lat: Decimal, lon: Decimal) -> Optional[str]:
    n = normalize_gym_name(name)
    lat_q, lon_q = normalize_gym_coords(lat, lon)
    if db.query(Gym.id).filter(Gym.name == n).first() is not None:
        return "同名岩馆已存在"
    if (
        db.query(Gym.id)
        .filter(Gym.latitude == lat_q, Gym.longitude == lon_q)
        .first()
        is not None
    ):
        return "相同坐标已存在"
    return None


@dataclass
class ApplyResult:
    inserted: int
    skipped: int
    errors: List[str]


def apply_import_rows(
    db: Session,
    rows: Sequence[GymImportRow],
    *,
    created_by_user_id: Any,
    dry_run: bool = False,
) -> ApplyResult:
    inserted = 0
    skipped = 0
    errors: List[str] = []
    seen_names: set[str] = set()
    seen_coords: set[str] = set()
    for row in rows:
        if not row.name or not row.city:
            skipped += 1
            errors.append(f"跳过（缺名称或城市）: {row.baidu_uid or row.name}")
            continue
        try:
            lat = Decimal(row.latitude)
            lon = Decimal(row.longitude)
        except Exception:
            skipped += 1
            errors.append(f"跳过（坐标无效）: {row.name}")
            continue
        name = normalize_gym_name(row.name)
        lat_q, lon_q = normalize_gym_coords(lat, lon)
        coord_key = f"{lat_q}:{lon_q}"
        if name in seen_names:
            skipped += 1
            errors.append(f"跳过（本批同名重复）: {name}")
            continue
        if coord_key in seen_coords:
            skipped += 1
            errors.append(f"跳过（本批同坐标重复）: {name}")
            continue
        conflict = _gym_exists(db, name, lat_q, lon_q)
        if conflict:
            skipped += 1
            errors.append(f"跳过（{conflict}）: {name}")
            continue
        if dry_run:
            seen_names.add(name)
            seen_coords.add(coord_key)
            inserted += 1
            continue
        gym = Gym(
            name=name,
            city=row.city.strip(),
            description=None,
            latitude=lat_q,
            longitude=lon_q,
            address=row.address or None,
            route_reset_cycle_days=30,
            created_by_user_id=created_by_user_id,
        )
        try:
            db.add(gym)
            db.commit()
            seen_names.add(name)
            seen_coords.add(coord_key)
            inserted += 1
        except IntegrityError:
            db.rollback()
            skipped += 1
            errors.append(f"跳过（库内唯一约束冲突）: {name}")
    return ApplyResult(inserted=inserted, skipped=skipped, errors=errors)


def resolve_created_by_user(db: Session, username: str) -> User:
    user = db.execute(select(User).where(User.username == username)).scalar_one_or_none()
    if user is None:
        raise ValueError(f"用户 {username} 不存在，无法作为 created_by")
    return user


def default_output_paths(repo_root: Path) -> tuple[Path, Path]:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d")
    base = repo_root / "data" / "gym_import"
    return (
        base / f"baidu_gyms_{stamp}.csv",
        base / f"baidu_gyms_{stamp}.meta.json",
    )


GYM_EXPORT_COLUMNS = [
    "id",
    "name",
    "city",
    "address",
    "latitude",
    "longitude",
    "route_reset_cycle_days",
    "description",
    "created_at",
    "created_by_user_id",
]


def export_gyms_csv(path: Path) -> int:
    from app.db import SessionLocal
    from app.models import Gym

    db = SessionLocal()
    try:
        rows = db.query(Gym).order_by(Gym.city, Gym.name).all()
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("w", encoding="utf-8-sig", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=GYM_EXPORT_COLUMNS)
            writer.writeheader()
            for g in rows:
                writer.writerow(
                    {
                        "id": str(g.id),
                        "name": g.name,
                        "city": g.city,
                        "address": g.address or "",
                        "latitude": str(g.latitude) if g.latitude is not None else "",
                        "longitude": str(g.longitude) if g.longitude is not None else "",
                        "route_reset_cycle_days": str(g.route_reset_cycle_days),
                        "description": (g.description or "").replace("\n", " "),
                        "created_at": g.created_at.isoformat() if g.created_at else "",
                        "created_by_user_id": str(g.created_by_user_id),
                    }
                )
        return len(rows)
    finally:
        db.close()
