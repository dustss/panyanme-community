"""岩馆打卡业务逻辑。"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import List, Optional, TYPE_CHECKING
from uuid import UUID

if TYPE_CHECKING:
    from starlette.requests import Request

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.baidu_driving import fetch_driving_legs_batched
from app.geo_coords import user_coords_to_bd09
from app.checkin_config import (
    CHECKIN_ONSITE_BONUS_DISTANCE_M,
    IM_HERE_MAX_DISTANCE_M,
    IM_HERE_MAX_DRIVING_DURATION_S,
    NEARBY_DRIVING_MAX_DURATION_S,
    NEARBY_DRIVING_MAX_GYMS,
    NEARBY_DRIVING_PREFILTER_RADIUS_M,
)
from app.geo_distance import bounding_box_degrees, haversine_distance_m, parse_gym_coordinates
from app.models import Gym, GymCheckIn, User
from app.services.activity import record_activity
from app.services.xp import grant_xp, merge_xp_award_results
from app.xp_config import (
    XP_GYM_CHECK_IN,
    XP_GYM_CHECK_IN_ONSITE_BONUS,
    gym_check_in_daily_dedupe_key,
    gym_check_in_onsite_bonus_dedupe_key,
    utc_calendar_date_str,
)
from app.schemas.xp import XpAwardOut


@dataclass(frozen=True)
class CheckInResult:
    check_in: GymCheckIn
    created: bool
    xp_award: Optional[XpAwardOut]
    challenge_xp_awards: List[dict] = field(default_factory=list)


def _utc_today() -> date:
    return datetime.now(timezone.utc).date()


def get_gym_check_in_stats(db: Session, gym_id: UUID) -> dict:
    total = db.execute(
        select(func.count()).select_from(GymCheckIn).where(GymCheckIn.gym_id == gym_id)
    ).scalar_one()
    unique_visitors = db.execute(
        select(func.count(func.distinct(GymCheckIn.user_id))).where(
            GymCheckIn.gym_id == gym_id
        )
    ).scalar_one()
    seven_days_ago = datetime.now(timezone.utc) - timedelta(days=7)
    last_7d = db.execute(
        select(func.count())
        .select_from(GymCheckIn)
        .where(
            GymCheckIn.gym_id == gym_id,
            GymCheckIn.checked_in_at >= seven_days_ago,
        )
    ).scalar_one()
    return {
        "total_check_ins": int(total or 0),
        "unique_visitors": int(unique_visitors or 0),
        "check_ins_last_7d": int(last_7d or 0),
    }


def user_checked_in_today(db: Session, user_id: UUID, gym_id: UUID) -> bool:
    today = _utc_today()
    row = db.execute(
        select(GymCheckIn.id).where(
            GymCheckIn.user_id == user_id,
            GymCheckIn.gym_id == gym_id,
            GymCheckIn.utc_date == today,
        )
    ).scalar_one_or_none()
    return row is not None


def user_checked_in_today_gym_ids(
    db: Session,
    user_id: UUID,
    gym_ids: list[UUID],
) -> set[UUID]:
    """Batch today's check-in state for nearby-gym lists."""
    if not gym_ids:
        return set()
    today = _utc_today()
    return set(
        db.execute(
            select(GymCheckIn.gym_id).where(
                GymCheckIn.user_id == user_id,
                GymCheckIn.gym_id.in_(gym_ids),
                GymCheckIn.utc_date == today,
            )
        ).scalars().all()
    )


def list_nearby_gyms(
    db: Session,
    *,
    latitude: float,
    longitude: float,
    radius_m: float,
    coord_type: str = "wgs84",
) -> List[tuple[Gym, float]]:
    origin_lat, origin_lon = latitude, longitude
    user_bd = user_coords_to_bd09(latitude, longitude, coord_type)
    if user_bd is not None:
        origin_lat, origin_lon = user_bd

    min_lat, max_lat, min_lon, max_lon = bounding_box_degrees(
        origin_lat, origin_lon, radius_m
    )
    rows = (
        db.execute(
            select(Gym).where(
                Gym.latitude.isnot(None),
                Gym.longitude.isnot(None),
                Gym.latitude >= min_lat,
                Gym.latitude <= max_lat,
                Gym.longitude >= min_lon,
                Gym.longitude <= max_lon,
            )
        )
        .scalars()
        .all()
    )
    out: List[tuple[Gym, float]] = []
    for gym in rows:
        coords = parse_gym_coordinates(gym.latitude, gym.longitude)
        if coords is None:
            continue
        dist = haversine_distance_m(origin_lat, origin_lon, coords[0], coords[1])
        if dist <= radius_m:
            out.append((gym, dist))
    out.sort(key=lambda x: x[1])
    return out


@dataclass(frozen=True)
class NearbyGymDrivingRow:
    gym: Gym
    distance_m: float
    driving_duration_s: int
    driving_duration_text: str
    driving_distance_m: int


def list_nearby_gyms_by_driving(
    db: Session,
    *,
    latitude: float,
    longitude: float,
    max_duration_s: int = NEARBY_DRIVING_MAX_DURATION_S,
    prefilter_radius_m: float = NEARBY_DRIVING_PREFILTER_RADIUS_M,
    coord_type: str = "wgs84",
    recalculate: bool = False,
    request: Optional["Request"] = None,
) -> tuple[List[NearbyGymDrivingRow], bool]:
    """
    按百度驾车耗时排序；仅保留 max_duration_s 内的岩馆。
    返回 (结果列表, 是否成功使用驾车算路)。
    """
    pairs = list_nearby_gyms(
        db,
        latitude=latitude,
        longitude=longitude,
        radius_m=prefilter_radius_m,
        coord_type=coord_type,
    )
    pairs = pairs[:NEARBY_DRIVING_MAX_GYMS]
    if not pairs:
        return [], True

    origin = user_coords_to_bd09(latitude, longitude, coord_type)
    if origin is not None and not recalculate:
        from app.services.nearby_driving_cache import get_cached_nearby_driving_rows

        cached_rows = get_cached_nearby_driving_rows(
            origin[0], origin[1], max_duration_s=max_duration_s
        )
        if cached_rows is not None:
            return cached_rows, True

    if origin is None:
        filtered = [(gym, dist) for gym, dist in pairs if dist <= prefilter_radius_m]
        filtered.sort(key=lambda x: x[1])
        return [
            NearbyGymDrivingRow(
                gym=gym,
                distance_m=dist,
                driving_duration_s=0,
                driving_duration_text="",
                driving_distance_m=0,
            )
            for gym, dist in filtered[:NEARBY_DRIVING_MAX_GYMS]
        ], False

    origin_lat, origin_lon = origin
    dest_coords: List[tuple[Gym, float, float]] = []
    for gym, dist in pairs:
        coords = parse_gym_coordinates(gym.latitude, gym.longitude)
        if coords is None:
            continue
        dest_coords.append((gym, dist, coords[0], coords[1]))

    if not dest_coords:
        return [], True

    from app.services.nearby_driving_cache import (
        begin_nearby_driving_inflight,
        clear_nearby_driving_inflight,
        complete_nearby_driving_inflight,
        get_cached_nearby_driving_rows,
        make_nearby_driving_cache_key,
        set_cached_nearby_driving_rows,
        wait_nearby_driving_inflight,
    )

    def _distance_fallback() -> tuple[List[NearbyGymDrivingRow], bool]:
        filtered = sorted(dest_coords, key=lambda x: x[1])
        return [
            NearbyGymDrivingRow(
                gym=gym,
                distance_m=dist,
                driving_duration_s=0,
                driving_duration_text="",
                driving_distance_m=0,
            )
            for gym, dist, _, _ in filtered[:NEARBY_DRIVING_MAX_GYMS]
        ], False

    cache_key = make_nearby_driving_cache_key(
        origin_lat, origin_lon, max_duration_s=max_duration_s
    )
    is_leader, inflight_event = begin_nearby_driving_inflight(cache_key)
    if not is_leader:
        inflight_event.wait(timeout=30.0)
        if not recalculate:
            cached_rows = get_cached_nearby_driving_rows(
                origin_lat, origin_lon, max_duration_s=max_duration_s
            )
            if cached_rows is not None:
                return cached_rows, True
        waited = wait_nearby_driving_inflight(cache_key, inflight_event)
        if waited is not None:
            return waited[0], waited[1]
        return _distance_fallback()

    result: Optional[tuple[List[NearbyGymDrivingRow], bool]] = None
    try:
        if request is not None:
            from app.ratelimit import enforce_nearby_driving_limit

            enforce_nearby_driving_limit(request)

        legs = fetch_driving_legs_batched(
            origin_lat,
            origin_lon,
            [(lat, lon) for _, _, lat, lon in dest_coords],
        )
        if legs is None:
            result = _distance_fallback()
            return result

        rows: List[NearbyGymDrivingRow] = []
        for (gym, dist, _, _), leg in zip(dest_coords, legs):
            if leg.duration_s <= 0 or leg.duration_s > max_duration_s:
                continue
            rows.append(
                NearbyGymDrivingRow(
                    gym=gym,
                    distance_m=dist,
                    driving_duration_s=leg.duration_s,
                    driving_duration_text=leg.duration_text,
                    driving_distance_m=leg.distance_m,
                )
            )
        rows.sort(key=lambda r: r.driving_duration_s)
        set_cached_nearby_driving_rows(
            origin_lat,
            origin_lon,
            max_duration_s=max_duration_s,
            rows=rows,
        )
        result = rows, True
        return result
    finally:
        if is_leader:
            if result is not None:
                complete_nearby_driving_inflight(cache_key, result)
            else:
                inflight_event.set()
            clear_nearby_driving_inflight(cache_key)


def _user_gym_haversine_m(
    user_latitude: float,
    user_longitude: float,
    gym_latitude: float,
    gym_longitude: float,
    *,
    coord_type: str = "wgs84",
) -> float:
    """
    用户坐标与岩馆 BD09LL 的近似直线距离（米）。
    coord_type=bd09ll 时用户坐标已与岩馆同系；wgs84 时优先 geoconv 再算。
    """
    user_bd = user_coords_to_bd09(user_latitude, user_longitude, coord_type)
    if user_bd is not None:
        return haversine_distance_m(
            user_bd[0], user_bd[1], gym_latitude, gym_longitude
        )
    return haversine_distance_m(
        user_latitude, user_longitude, gym_latitude, gym_longitude
    )


def _check_in_distance_and_onsite_bonus(
    gym: Gym,
    client_latitude: Optional[float],
    client_longitude: Optional[float],
    *,
    coord_type: str = "wgs84",
) -> tuple[Optional[float], bool]:
    """返回 (距馆米数或 None, 是否满足到店额外奖励距离)。"""
    if client_latitude is None or client_longitude is None:
        return None, False
    coords = parse_gym_coordinates(gym.latitude, gym.longitude)
    if coords is None:
        return None, False
    dist_m = _user_gym_haversine_m(
        client_latitude,
        client_longitude,
        coords[0],
        coords[1],
        coord_type=coord_type,
    )
    return dist_m, dist_m <= CHECKIN_ONSITE_BONUS_DISTANCE_M


def is_within_im_here_range(
    *,
    distance_m: Optional[float],
    driving_duration_s: Optional[int] = None,
) -> bool:
    if distance_m is not None and distance_m <= IM_HERE_MAX_DISTANCE_M:
        return True
    if (
        driving_duration_s is not None
        and driving_duration_s > 0
        and driving_duration_s <= IM_HERE_MAX_DRIVING_DURATION_S
    ):
        return True
    return False


def resolve_im_here_proximity(
    gym: Gym,
    *,
    latitude: float,
    longitude: float,
    coord_type: str = "wgs84",
    request: Optional["Request"] = None,
) -> tuple[float, bool]:
    """
    校验用户是否在「我在这儿」范围内。
    返回 (直线距离米, 是否在范围内)。
    """
    coords = parse_gym_coordinates(gym.latitude, gym.longitude)
    if coords is None:
        return 0.0, False

    user_bd = user_coords_to_bd09(latitude, longitude, coord_type)
    if user_bd is not None:
        dist_m = haversine_distance_m(user_bd[0], user_bd[1], coords[0], coords[1])
    else:
        dist_m = haversine_distance_m(latitude, longitude, coords[0], coords[1])

    if is_within_im_here_range(distance_m=dist_m):
        return dist_m, True

    if dist_m > NEARBY_DRIVING_PREFILTER_RADIUS_M:
        return dist_m, False

    origin = user_bd
    if origin is None:
        return dist_m, False
    # 岩馆坐标来自百度选点，已是 BD09LL；与 list_nearby_gyms_by_driving 一致，勿二次 geoconv
    dest = coords

    if request is not None:
        from app.ratelimit import enforce_nearby_driving_limit

        enforce_nearby_driving_limit(request)

    legs = fetch_driving_legs_batched(origin[0], origin[1], [(dest[0], dest[1])])
    if not legs:
        return dist_m, False
    leg = legs[0]
    within = is_within_im_here_range(
        distance_m=dist_m,
        driving_duration_s=leg.duration_s if leg.duration_s > 0 else None,
    )
    return dist_m, within


@dataclass(frozen=True)
class ImHereResult:
    check_in: CheckInResult
    plan: Optional[object]
    plan_created: bool


def perform_im_here(
    db: Session,
    *,
    user: User,
    gym: Gym,
    client_latitude: float,
    client_longitude: float,
    coord_type: str = "wgs84",
    request: Optional["Request"] = None,
) -> ImHereResult:
    """在馆附近打卡，并创建今日当前时段的公开约爬计划（幂等）。"""
    from app.models.climbing_plan import PlanVisibility
    from app.services.climbing_plan import (
        create_plan,
        find_user_active_plan_at_slot,
        infer_current_time_slot,
        today_shanghai,
    )

    # 距离/驾车范围已在展示「我在这儿」时判定，提交时不再二次校验。
    check_in_result = perform_check_in(
        db,
        user=user,
        gym=gym,
        client_latitude=client_latitude,
        client_longitude=client_longitude,
        coord_type=coord_type,
    )

    plan_date = today_shanghai()
    time_slot = infer_current_time_slot()
    existing = find_user_active_plan_at_slot(
        db,
        user_id=user.id,
        gym_id=gym.id,
        plan_date=plan_date,
        time_slot=time_slot,
    )
    if existing is not None:
        return ImHereResult(
            check_in=check_in_result,
            plan=existing,
            plan_created=False,
        )

    try:
        plan = create_plan(
            db,
            user=user,
            gym_id=gym.id,
            plan_date=plan_date,
            time_slot=time_slot,
            starts_at=None,
            ends_at=None,
            note=None,
            visibility=PlanVisibility.public.value,
        )
        plan_created = True
    except ValueError as exc:
        if str(exc) != "你已在该时段有攀爬计划":
            raise
        existing = find_user_active_plan_at_slot(
            db,
            user_id=user.id,
            gym_id=gym.id,
            plan_date=plan_date,
            time_slot=time_slot,
        )
        plan = existing
        plan_created = False

    return ImHereResult(
        check_in=check_in_result,
        plan=plan,
        plan_created=plan_created,
    )


def perform_check_in(
    db: Session,
    *,
    user: User,
    gym: Gym,
    client_latitude: Optional[float] = None,
    client_longitude: Optional[float] = None,
    coord_type: str = "wgs84",
) -> CheckInResult:
    dist_m, onsite_bonus = _check_in_distance_and_onsite_bonus(
        gym,
        client_latitude,
        client_longitude,
        coord_type=coord_type,
    )

    today = _utc_today()
    day_str = utc_calendar_date_str()
    existing = db.execute(
        select(GymCheckIn).where(
            GymCheckIn.user_id == user.id,
            GymCheckIn.gym_id == gym.id,
            GymCheckIn.utc_date == today,
        )
    ).scalar_one_or_none()
    if existing is not None:
        return CheckInResult(check_in=existing, created=False, xp_award=None, challenge_xp_awards=[])

    check_in = GymCheckIn(
        user_id=user.id,
        gym_id=gym.id,
        utc_date=today,
        client_latitude=(
            Decimal(str(round(client_latitude, 6)))
            if client_latitude is not None
            else None
        ),
        client_longitude=(
            Decimal(str(round(client_longitude, 6)))
            if client_longitude is not None
            else None
        ),
        distance_m=Decimal(str(round(dist_m, 2))) if dist_m is not None else None,
    )
    db.add(check_in)
    db.flush()

    _update_check_in_streak(user, today)

    record_activity(
        db,
        user_id=user.id,
        kind="gym_check_in",
        dedupe_key=f"gym_check_in:{gym.id}:{day_str}",
        occurred_at=check_in.checked_in_at,
        payload={
            "gym_id": str(gym.id),
            "gym_name": gym.name,
            "gym_city": gym.city,
        },
    )

    xp_awards = [
        grant_xp(
            db,
            user_id=user.id,
            action="gym_check_in",
            dedupe_key=gym_check_in_daily_dedupe_key(user.id, gym.id, day_str),
            xp_delta=XP_GYM_CHECK_IN,
            ref_gym_id=gym.id,
        )
    ]
    if onsite_bonus:
        xp_awards.append(
            grant_xp(
                db,
                user_id=user.id,
                action="gym_check_in_onsite",
                dedupe_key=gym_check_in_onsite_bonus_dedupe_key(
                    user.id, gym.id, day_str
                ),
                xp_delta=XP_GYM_CHECK_IN_ONSITE_BONUS,
                ref_gym_id=gym.id,
            )
        )

    from app.services.challenge_progress import sync_user_gym_challenges
    from app.services.achievements import check_achievements_after_check_in
    from app.services.onboarding import advance_onboarding

    challenge_awards = sync_user_gym_challenges(db, user_id=user.id, gym_id=gym.id)
    check_achievements_after_check_in(db, user=user)
    if user.onboarding_completed_at is None:
        ob = advance_onboarding(db, user=user, action="check_in", gym_id=gym.id)
        xp_awards.extend(ob.get("xp_results") or [])
    merged = merge_xp_award_results(xp_awards)

    return CheckInResult(
        check_in=check_in,
        created=True,
        xp_award=merged,
        challenge_xp_awards=challenge_awards,
    )


def _update_check_in_streak(user: User, today: date) -> None:
    last = user.last_check_in_utc_date
    streak = int(user.check_in_streak_days or 0)
    if last is None:
        streak = 1
    elif last == today:
        pass
    elif last == today - timedelta(days=1):
        streak += 1
    else:
        streak = 1
    user.last_check_in_utc_date = today
    user.check_in_streak_days = streak
