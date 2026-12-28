"""更新用户最近上线时间（节流，避免每个请求都写库）。"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import or_, update
from sqlalchemy.orm import Session

from app.models import User

_THROTTLE = timedelta(minutes=5)


def touch_last_seen(db: Session, user_id: UUID, *, force: bool = False) -> None:
    """将 last_seen_at 设为当前时间；默认 5 分钟内已更新则跳过。"""
    now = datetime.now(timezone.utc)
    stmt = update(User).where(User.id == user_id)
    if not force:
        cutoff = now - _THROTTLE
        stmt = stmt.where(
            or_(User.last_seen_at.is_(None), User.last_seen_at < cutoff)
        )
    result = db.execute(stmt.values(last_seen_at=now))
    if result.rowcount:
        db.commit()
