"""Publish site-wide update announcements to all eligible users."""
from __future__ import annotations

import json
from uuid import UUID

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.models import SiteUpdateAnnouncement, User, UserNotificationPreference
from app.models.notification import NotificationKind


def _eligible_user_count(db: Session) -> int:
    return int(
        db.execute(
            select(func.count())
            .select_from(User)
            .outerjoin(
                UserNotificationPreference,
                UserNotificationPreference.user_id == User.id,
            )
            .where(
                (UserNotificationPreference.allow_site_update.is_(True))
                | (UserNotificationPreference.user_id.is_(None))
            )
        ).scalar_one()
    )


def publish_site_update(
    db: Session,
    *,
    title: str,
    body: str,
    version_label: str | None,
    publisher_id: UUID | None,
) -> tuple[SiteUpdateAnnouncement, int]:
    announcement = SiteUpdateAnnouncement(
        title=title.strip(),
        body=body.strip(),
        version_label=(version_label or "").strip() or None,
        published_by_id=publisher_id,
        recipient_count=0,
    )
    db.add(announcement)
    db.flush()

    payload = {"announcement_id": str(announcement.id)}
    if announcement.version_label:
        payload["version_label"] = announcement.version_label

    notify_body = announcement.body
    if len(notify_body) > 280:
        notify_body = notify_body[:280].rstrip() + "…"

    db.execute(
        text(
            """
            INSERT INTO user_notifications (id, user_id, kind, title, body, payload, created_at)
            SELECT gen_random_uuid(), u.id, :kind, :title, :body, CAST(:payload AS jsonb), now()
            FROM users u
            LEFT JOIN user_notification_preferences p ON p.user_id = u.id
            WHERE COALESCE(p.allow_site_update, true) = true
            """
        ),
        {
            "kind": NotificationKind.site_update.value,
            "title": announcement.title,
            "body": notify_body,
            "payload": json.dumps(payload),
        },
    )
    recipient_count = _eligible_user_count(db)
    announcement.recipient_count = recipient_count
    db.commit()
    db.refresh(announcement)
    return announcement, recipient_count
