"""Runtime site settings (admin-togglable, stored in DB)."""
from __future__ import annotations

import time
from threading import Lock

from sqlalchemy.orm import Session

from app.config import settings
from app.models.site_runtime_settings import SiteRuntimeSettings

_CACHE_TTL_SEC = 3.0
_cache_lock = Lock()
_cached_guard_toggle: tuple[float, bool] | None = None


def _invalidate_cache() -> None:
    global _cached_guard_toggle
    with _cache_lock:
        _cached_guard_toggle = None


def get_site_runtime_settings(db: Session) -> SiteRuntimeSettings:
    row = db.get(SiteRuntimeSettings, 1)
    if row is None:
        row = SiteRuntimeSettings(id=1, image_guard_enabled=True)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def get_image_guard_admin_toggle(db: Session) -> bool:
    global _cached_guard_toggle
    now = time.monotonic()
    with _cache_lock:
        if _cached_guard_toggle is not None:
            ts, val = _cached_guard_toggle
            if now - ts < _CACHE_TTL_SEC:
                return val
    val = get_site_runtime_settings(db).image_guard_enabled
    with _cache_lock:
        _cached_guard_toggle = (now, val)
    return val


def set_image_guard_admin_toggle(db: Session, enabled: bool) -> SiteRuntimeSettings:
    row = get_site_runtime_settings(db)
    row.image_guard_enabled = enabled
    db.commit()
    db.refresh(row)
    _invalidate_cache()
    return row


def image_guard_env_capable() -> bool:
    return settings.image_guard_mode == "on"


def effective_image_guard_enabled(db: Session) -> bool:
    if not image_guard_env_capable():
        return False
    return get_image_guard_admin_toggle(db)
