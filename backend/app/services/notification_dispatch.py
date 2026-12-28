"""Create in-site notifications when prefs allow (same Session / transaction as caller)."""
from typing import Any, Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Gym, GymAdminMembership, Route, User, UserGymFavorite
from app.models.notification import (
    NotificationKind,
    UserNotification,
    UserNotificationPreference,
)


def ensure_prefs(db: Session, user_id: UUID) -> UserNotificationPreference:
    row = db.get(UserNotificationPreference, user_id)
    if row is None:
        row = UserNotificationPreference(user_id=user_id)
        db.add(row)
        db.flush()
    return row


def maybe_notify(
    db: Session,
    *,
    recipient_id: UUID,
    kind: NotificationKind,
    title: str,
    body: Optional[str] = None,
    payload: Optional[dict[str, Any]] = None,
) -> None:
    prefs = ensure_prefs(db, recipient_id)
    field = UserNotification.pref_field_for_kind(kind)
    if not getattr(prefs, field):
        return
    db.add(
        UserNotification(
            user_id=recipient_id,
            kind=kind.value,
            title=title,
            body=body,
            payload=payload,
        )
    )


def notify_gym_admin_promoted(
    db: Session, *, recipient_id: UUID, gym: Gym
) -> None:
    maybe_notify(
        db,
        recipient_id=recipient_id,
        kind=NotificationKind.gym_admin_promoted,
        title="你已成为岩馆管理员",
        body=f"「{gym.name}」的管理员权限已为你开通。",
        payload={"gym_id": str(gym.id), "gym_name": gym.name},
    )


def notify_route_tried(
    db: Session,
    *,
    route: Route,
    actor: User,
) -> None:
    owner_id = route.created_by_user_id
    if owner_id == actor.id:
        return
    maybe_notify(
        db,
        recipient_id=owner_id,
        kind=NotificationKind.route_tried,
        title="你的线路收获了新的尝试",
        body=f"@{actor.username} 尝试了「{route.title}」。",
        payload={
            "route_id": str(route.id),
            "route_title": route.title,
            "gym_id": str(route.gym_id),
            "actor_username": actor.username,
        },
    )


def notify_route_new_beta(
    db: Session,
    *,
    route: Route,
    actor: User,
) -> None:
    owner_id = route.created_by_user_id
    if owner_id == actor.id:
        return
    maybe_notify(
        db,
        recipient_id=owner_id,
        kind=NotificationKind.route_new_beta,
        title="你的线路有新的 Beta",
        body=f"@{actor.username} 为「{route.title}」发布了 Beta。",
        payload={
            "route_id": str(route.id),
            "route_title": route.title,
            "gym_id": str(route.gym_id),
            "actor_username": actor.username,
        },
    )


def notify_gym_followers_route_event(
    db: Session,
    *,
    route: Route,
    gym: Gym,
    event: str,
    actor: Optional[User] = None,
    extra_body: Optional[str] = None,
) -> None:
    """通知关注该岩馆的用户：新线路上传或线路信息更新。"""
    follower_ids = {
        r[0]
        for r in db.execute(
            select(UserGymFavorite.user_id).where(UserGymFavorite.gym_id == gym.id)
        ).all()
    }
    if actor is not None:
        follower_ids.discard(actor.id)
    if not follower_ids:
        return
    if event == "created":
        title = "关注的岩馆有新线路"
        body = extra_body or f"「{gym.name}」上传了新线路「{route.title}」。"
    else:
        title = "关注的岩馆线路有更新"
        body = extra_body or f"「{gym.name}」的线路「{route.title}」已更新。"
    payload = {
        "route_id": str(route.id),
        "route_title": route.title,
        "gym_id": str(gym.id),
        "gym_name": gym.name,
        "event": event,
    }
    if actor is not None:
        payload["actor_username"] = actor.username
    for uid in follower_ids:
        maybe_notify(
            db,
            recipient_id=uid,
            kind=NotificationKind.gym_new_route,
            title=title,
            body=body,
            payload=payload,
        )


def notify_gym_admins_new_route(
    db: Session,
    *,
    route: Route,
    uploader: User,
    gym: Gym,
) -> None:
    rows = db.execute(
        select(GymAdminMembership.user_id).where(GymAdminMembership.gym_id == gym.id)
    ).all()
    recipient_ids = {r[0] for r in rows}
    recipient_ids.discard(uploader.id)
    for uid in recipient_ids:
        maybe_notify(
            db,
            recipient_id=uid,
            kind=NotificationKind.gym_new_route,
            title="岩馆有新线路",
            body=f"@{uploader.username} 在「{gym.name}」上传了线路「{route.title}」。",
            payload={
                "route_id": str(route.id),
                "route_title": route.title,
                "gym_id": str(gym.id),
                "gym_name": gym.name,
                "uploader_username": uploader.username,
            },
        )


def notify_challenge_completed(
    db: Session, *, challenge: "GymChallenge", user_id: UUID
) -> None:
    from app.models.gym_challenge import GymChallenge

    maybe_notify(
        db,
        recipient_id=user_id,
        kind=NotificationKind.challenge_completed,
        title="挑战完成",
        body=f"你已完成挑战「{challenge.title}」。",
        payload={
            "challenge_id": str(challenge.id),
            "gym_id": str(challenge.gym_id),
            "challenge_title": challenge.title,
        },
    )


def notify_challenge_progress(
    db: Session,
    *,
    user_id: UUID,
    challenge: "GymChallenge",
    current: int,
    target: int,
) -> None:
    if target <= 0 or current < target * 0.8:
        return
    maybe_notify(
        db,
        recipient_id=user_id,
        kind=NotificationKind.challenge_progress,
        title="挑战进度更新",
        body=f"「{challenge.title}」已完成 {current}/{target}。",
        payload={
            "challenge_id": str(challenge.id),
            "current": current,
            "target": target,
        },
    )


def notify_new_follower(
    db: Session, *, recipient_id: UUID, follower: User
) -> None:
    maybe_notify(
        db,
        recipient_id=recipient_id,
        kind=NotificationKind.new_follower,
        title="你有新的关注者",
        body=f"@{follower.username} 关注了你。",
        payload={"follower_username": follower.username, "follower_id": str(follower.id)},
    )


def notify_follow_activity(
    db: Session,
    *,
    recipient_id: UUID,
    actor: User,
    kind: str,
    summary: str,
    payload: dict[str, Any],
) -> None:
    maybe_notify(
        db,
        recipient_id=recipient_id,
        kind=NotificationKind.follow_activity,
        title=f"@{actor.username} 有新的动态",
        body=summary,
        payload={**payload, "actor_username": actor.username},
    )


def notify_achievement_earned(
    db: Session, *, user_id: UUID, achievement: "UserAchievement"
) -> None:
    from app.models.user_achievement import UserAchievement

    maybe_notify(
        db,
        recipient_id=user_id,
        kind=NotificationKind.achievement_earned,
        title="获得成就",
        body=f"「{achievement.title}」",
        payload={"achievement_key": achievement.achievement_key},
    )


def notify_plan_overlap(
    db: Session,
    *,
    recipient_id: UUID,
    actor: User,
    gym: Gym,
    plan: "ClimbingPlan",
) -> None:
    from app.models.climbing_plan import ClimbingPlan
    from app.services.climbing_plan import time_slot_label

    if recipient_id == actor.id:
        return
    slot = time_slot_label(plan.time_slot)
    maybe_notify(
        db,
        recipient_id=recipient_id,
        kind=NotificationKind.plan_overlap,
        title="有人和你约同一时段",
        body=f"@{actor.username} 也计划在 {plan.plan_date} {slot} 去「{gym.name}」。",
        payload={
            "plan_id": str(plan.id),
            "gym_id": str(gym.id),
            "gym_name": gym.name,
            "actor_username": actor.username,
            "plan_date": plan.plan_date.isoformat(),
            "time_slot": plan.time_slot,
        },
    )


def notify_plan_reminder(
    db: Session,
    *,
    recipient_id: UUID,
    gym: Gym,
    plan: "ClimbingPlan",
) -> None:
    from app.models.climbing_plan import ClimbingPlan
    from app.services.climbing_plan import time_slot_label

    slot = time_slot_label(plan.time_slot)
    maybe_notify(
        db,
        recipient_id=recipient_id,
        kind=NotificationKind.plan_reminder,
        title="攀爬计划即将开始",
        body=f"你计划在 {plan.plan_date} {slot} 去「{gym.name}」，别忘了打卡记录。",
        payload={
            "plan_id": str(plan.id),
            "gym_id": str(gym.id),
            "gym_name": gym.name,
            "plan_date": plan.plan_date.isoformat(),
            "time_slot": plan.time_slot,
        },
    )
