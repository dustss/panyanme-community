"""岩馆名称与地图坐标唯一性校验（创建 / 更新）。"""
from decimal import Decimal
from typing import Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import Gym

COORD_QUANT = Decimal("0.000001")


def normalize_gym_name(name: str) -> str:
    return name.strip()


def normalize_gym_coords(
    latitude: Decimal, longitude: Decimal
) -> tuple[Decimal, Decimal]:
    return (
        latitude.quantize(COORD_QUANT),
        longitude.quantize(COORD_QUANT),
    )


def _name_conflict_query(db: Session, name: str, exclude_gym_id: Optional[UUID] = None):
    q = db.query(Gym.id).filter(Gym.name == name)
    if exclude_gym_id is not None:
        q = q.filter(Gym.id != exclude_gym_id)
    return q


def _coords_conflict_query(
    db: Session,
    latitude: Decimal,
    longitude: Decimal,
    exclude_gym_id: Optional[UUID] = None,
):
    lat, lon = normalize_gym_coords(latitude, longitude)
    q = db.query(Gym.id).filter(Gym.latitude == lat, Gym.longitude == lon)
    if exclude_gym_id is not None:
        q = q.filter(Gym.id != exclude_gym_id)
    return q


def ensure_gym_name_available(
    db: Session,
    name: str,
    *,
    exclude_gym_id: Optional[UUID] = None,
) -> str:
    normalized = normalize_gym_name(name)
    if not normalized:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "岩馆名称不能为空",
        )
    if _name_conflict_query(db, normalized, exclude_gym_id).first() is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "已存在同名岩馆，请勿重复创建",
        )
    return normalized


def ensure_gym_coords_available(
    db: Session,
    latitude: Decimal,
    longitude: Decimal,
    *,
    exclude_gym_id: Optional[UUID] = None,
) -> tuple[Decimal, Decimal]:
    lat, lon = normalize_gym_coords(latitude, longitude)
    if _coords_conflict_query(db, lat, lon, exclude_gym_id).first() is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "已存在相同坐标的岩馆，请勿重复录入",
        )
    return lat, lon


def ensure_gym_location_fields(
    db: Session,
    *,
    name: str,
    latitude: Decimal,
    longitude: Decimal,
    exclude_gym_id: Optional[UUID] = None,
) -> tuple[str, Decimal, Decimal]:
    """创建或更新时同时校验名称与坐标均不与他人重复。"""
    normalized_name = ensure_gym_name_available(
        db, name, exclude_gym_id=exclude_gym_id
    )
    lat, lon = ensure_gym_coords_available(
        db, latitude, longitude, exclude_gym_id=exclude_gym_id
    )
    return normalized_name, lat, lon
