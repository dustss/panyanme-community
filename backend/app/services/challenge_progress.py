"""岩馆挑战进度计算与同步。"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.models import (
    ChallengeStatus,
    ChallengeType,
    GymChallenge,
    GymChallengeParticipation,
    GymCheckIn,
    Route,
    RouteUserInteraction,
    User,
)
from app.services.xp import grant_xp, merge_xp_award_results
from app.xp_config import XP_CHALLENGE_COMPLETED


def _target_from_rules(rules: dict[str, Any]) -> int:
    t = int(rules.get("target_count") or 1)
    return max(1, t)


def _challenge_window(challenge: GymChallenge) -> tuple[datetime, datetime]:
    return challenge.starts_at, challenge.ends_at


def compute_progress_value(
    db: Session,
    *,
    user_id: UUID,
    challenge: GymChallenge,
) -> tuple[int, dict[str, Any]]:
    """返回 (current_value, progress_json)。"""
    rules = dict(challenge.rules_json or {})
    start, end = _challenge_window(challenge)
    gym_id = challenge.gym_id
    ctype = challenge.challenge_type

    if ctype == ChallengeType.check_in_count.value:
        cnt = db.execute(
            select(func.count())
            .select_from(GymCheckIn)
            .where(
                GymCheckIn.user_id == user_id,
                GymCheckIn.gym_id == gym_id,
                GymCheckIn.checked_in_at >= start,
                GymCheckIn.checked_in_at <= end,
            )
        ).scalar_one()
        return int(cnt or 0), {"check_ins": int(cnt or 0)}

    if ctype == ChallengeType.route_completed_count.value:
        diffs = rules.get("difficulties")
        q = (
            select(func.count(func.distinct(RouteUserInteraction.route_id)))
            .join(Route, Route.id == RouteUserInteraction.route_id)
            .where(
                RouteUserInteraction.user_id == user_id,
                RouteUserInteraction.completed.is_(True),
                Route.gym_id == gym_id,
                RouteUserInteraction.updated_at >= start,
                RouteUserInteraction.updated_at <= end,
            )
        )
        if diffs:
            q = q.where(Route.difficulty.in_(diffs))
        cnt = db.execute(q).scalar_one()
        return int(cnt or 0), {"completions": int(cnt or 0)}

    if ctype == ChallengeType.distinct_holds_colors.value:
        cnt = db.execute(
            select(func.count(func.distinct(Route.holds_color)))
            .join(RouteUserInteraction, RouteUserInteraction.route_id == Route.id)
            .where(
                RouteUserInteraction.user_id == user_id,
                RouteUserInteraction.completed.is_(True),
                Route.gym_id == gym_id,
                Route.holds_color.isnot(None),
                RouteUserInteraction.updated_at >= start,
                RouteUserInteraction.updated_at <= end,
            )
        ).scalar_one()
        return int(cnt or 0), {"distinct_colors": int(cnt or 0)}

    if ctype == ChallengeType.beta_count.value:
        cnt = db.execute(
            select(func.count(func.distinct(RouteUserInteraction.route_id)))
            .join(Route, Route.id == RouteUserInteraction.route_id)
            .where(
                RouteUserInteraction.user_id == user_id,
                Route.gym_id == gym_id,
                RouteUserInteraction.comment.isnot(None),
                func.length(func.trim(RouteUserInteraction.comment)) > 0,
                RouteUserInteraction.updated_at >= start,
                RouteUserInteraction.updated_at <= end,
            )
        ).scalar_one()
        return int(cnt or 0), {"betas": int(cnt or 0)}

    if ctype == ChallengeType.routes_uploaded_liked.value:
        min_likes = int(rules.get("min_likes") or 1)
        subq = (
            select(Route.id)
            .where(
                Route.gym_id == gym_id,
                Route.created_by_user_id == user_id,
                Route.created_at >= start,
                Route.created_at <= end,
            )
        )
        route_ids = [r for r in db.execute(subq).scalars().all()]
        if not route_ids:
            return 0, {"qualified_routes": 0}
        qualified = 0
        for rid in route_ids:
            tries = db.execute(
                select(func.coalesce(func.sum(RouteUserInteraction.try_count), 0))
                .select_from(RouteUserInteraction)
                .where(RouteUserInteraction.route_id == rid)
            ).scalar_one()
            # min_likes 规则字段保留兼容：按「尝试过的去重用户数」或总次数均可；
            # 此处用 try_count > 0 的用户数，与旧「喜爱人数」语义更接近。
            try_users = db.execute(
                select(func.count())
                .select_from(RouteUserInteraction)
                .where(
                    RouteUserInteraction.route_id == rid,
                    RouteUserInteraction.try_count > 0,
                )
            ).scalar_one()
            _ = tries  # 总次数可供后续规则扩展
            if int(try_users or 0) >= min_likes:
                qualified += 1
        return qualified, {"qualified_routes": qualified}

    return 0, {}


def ensure_participation(
    db: Session, *, user_id: UUID, challenge: GymChallenge
) -> GymChallengeParticipation:
    row = db.execute(
        select(GymChallengeParticipation).where(
            GymChallengeParticipation.user_id == user_id,
            GymChallengeParticipation.challenge_id == challenge.id,
        )
    ).scalar_one_or_none()
    target = _target_from_rules(challenge.rules_json or {})
    if row is not None:
        if row.target_value != target:
            row.target_value = target
        return row
    row = GymChallengeParticipation(
        user_id=user_id,
        challenge_id=challenge.id,
        target_value=target,
        current_value=0,
        progress_json={},
    )
    db.add(row)
    db.flush()
    return row


def refresh_participation(
    db: Session, *, participation: GymChallengeParticipation, challenge: GymChallenge
) -> Optional[dict[str, Any]]:
    """更新进度；若刚完成则发 XP 并返回 award dict。"""
    if participation.completed_at is not None:
        return None
    if challenge.status != ChallengeStatus.active.value:
        now = datetime.now(timezone.utc)
        if now < challenge.starts_at or now > challenge.ends_at:
            return None

    current, progress = compute_progress_value(
        db, user_id=participation.user_id, challenge=challenge
    )
    prev = int(participation.current_value or 0)
    participation.current_value = current
    participation.progress_json = progress
    target = participation.target_value
    if (
        participation.completed_at is None
        and target > 0
        and prev < int(target * 0.8)
        and current >= int(target * 0.8)
    ):
        from app.services.notification_dispatch import notify_challenge_progress

        notify_challenge_progress(
            db,
            user_id=participation.user_id,
            challenge=challenge,
            current=current,
            target=target,
        )
    award_out = None
    if current >= target:
        participation.completed_at = datetime.now(timezone.utc)
        xp = int(challenge.xp_reward or XP_CHALLENGE_COMPLETED)
        result = grant_xp(
            db,
            user_id=participation.user_id,
            action="challenge_completed",
            dedupe_key=f"challenge_completed:{challenge.id}",
            xp_delta=xp,
            ref_gym_id=challenge.gym_id,
        )
        merged = merge_xp_award_results([result])
        if merged:
            award_out = merged.model_dump()
        from app.services.notification_dispatch import notify_challenge_completed
        from app.services.achievements import check_achievements_after_challenge

        notify_challenge_completed(db, challenge=challenge, user_id=participation.user_id)
        check_achievements_after_challenge(db, user_id=participation.user_id)
    return award_out


def sync_user_gym_challenges(
    db: Session, *, user_id: UUID, gym_id: UUID
) -> list[dict[str, Any]]:
    """对该用户在该馆所有进行中挑战刷新进度。返回新完成的 XP awards。"""
    now = datetime.now(timezone.utc)
    challenges = (
        db.execute(
            select(GymChallenge).where(
                GymChallenge.gym_id == gym_id,
                GymChallenge.status == ChallengeStatus.active.value,
                GymChallenge.starts_at <= now,
                GymChallenge.ends_at >= now,
            )
        )
        .scalars()
        .all()
    )
    awards: list[dict[str, Any]] = []
    for ch in challenges:
        part = ensure_participation(db, user_id=user_id, challenge=ch)
        out = refresh_participation(db, participation=part, challenge=ch)
        if out:
            awards.append(out)
    return awards


def sync_user_all_active_challenges(db: Session, *, user_id: UUID) -> list[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    challenge_ids = db.execute(
        select(GymChallengeParticipation.challenge_id).where(
            GymChallengeParticipation.user_id == user_id,
            GymChallengeParticipation.completed_at.is_(None),
        )
    ).scalars().all()
    if not challenge_ids:
        # 也尝试未加入但馆内有活跃挑战 — 仅在有互动时由 gym 维度 sync 触发
        return []
    awards: list[dict[str, Any]] = []
    for cid in challenge_ids:
        ch = db.get(GymChallenge, cid)
        if ch is None or ch.status != ChallengeStatus.active.value:
            continue
        if ch.starts_at > now or ch.ends_at < now:
            continue
        part = ensure_participation(db, user_id=user_id, challenge=ch)
        out = refresh_participation(db, participation=part, challenge=ch)
        if out:
            awards.append(out)
    return awards
