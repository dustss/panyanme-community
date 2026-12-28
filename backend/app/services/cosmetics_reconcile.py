"""按当前等级回填用户已解锁装扮（幂等，只增不减）。"""
from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models import User
from app.xp_config import (
    cosmetics_unlocked_through_level,
    level_from_xp,
    normalize_cosmetic_key,
)


def reconcile_user_cosmetics(db: Session, user: User) -> bool:
    """合并应有装扮到 unlocked_cosmetic_keys；归一化装备 key。有变更时返回 True。"""
    changed = False
    level = level_from_xp(int(user.xp_total or 0))
    expected = cosmetics_unlocked_through_level(level)

    existing_raw: list[Any] = list(user.unlocked_cosmetic_keys or [])
    existing = [normalize_cosmetic_key(str(k)) for k in existing_raw if k]
    merged: list[str] = []
    for k in existing + expected:
        if k not in merged:
            merged.append(k)
    if merged != existing_raw:
        user.unlocked_cosmetic_keys = merged
        changed = True

    unlocked_set = set(merged)
    frame = user.equipped_avatar_frame_key
    if frame:
        nf = normalize_cosmetic_key(frame)
        if nf != frame:
            user.equipped_avatar_frame_key = nf
            changed = True
            frame = nf
        if frame not in unlocked_set:
            user.equipped_avatar_frame_key = None
            changed = True

    prefix = user.equipped_title_prefix_key
    if prefix:
        np = normalize_cosmetic_key(prefix)
        if np != prefix:
            user.equipped_title_prefix_key = np
            changed = True
            prefix = np
        if prefix not in unlocked_set:
            user.equipped_title_prefix_key = None
            changed = True

    if changed:
        db.add(user)
        db.commit()
        db.refresh(user)
    return changed
