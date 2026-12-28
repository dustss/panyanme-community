"""Admin endpoints for user governance: list / change role / delete users.

只允许 `admin` 访问。规则：
- 不允许操作自己（防止自我降级 / 自删导致全站没有管理员）
- 不允许把 `admin` 改角色或删除（一律 403）
- 角色只能在 `normal` ↔ `uploader` 间切换
- 删除用户时：互动 (route_user_interactions) 因 ON DELETE CASCADE 自动清掉；
  若该用户名下还存在 gyms / routes（RESTRICT），返回 409 提示先迁移或先删除其内容。
"""
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import asc, desc, func, nulls_last, or_, select
from sqlalchemy.orm import Session, joinedload

from app.db import get_db
from app.deps import require_admin
from app.models import Gym, FeedbackStatus, GymAdminMembership, Route, SiteFeedback, User, UserRole
from app.schemas.admin import (
    AdminUserItem,
    AdminUserListResponse,
    AdminUserRoleUpdate,
)
from app.schemas.feedback import (
    AdminFeedbackItem,
    AdminFeedbackListResponse,
    AdminFeedbackStatusUpdate,
)
from app.schemas.site_settings import (
    AdminVisionGuardSettingsOut,
    AdminVisionGuardSettingsUpdate,
)
from app.services.site_runtime_settings import (
    effective_image_guard_enabled,
    get_image_guard_admin_toggle,
    image_guard_env_capable,
    set_image_guard_admin_toggle,
)
from app.config import settings

router = APIRouter()


def _to_item(
    u: User,
    gym_count: int,
    route_count: int,
    administered_gyms: Optional[list[Gym]] = None,
) -> AdminUserItem:
    return AdminUserItem(
        id=u.id,
        username=u.username,
        nickname=u.nickname,
        avatar_url=u.avatar_url,
        role=u.role,
        created_at=u.created_at,
        last_seen_at=u.last_seen_at,
        gym_count=gym_count,
        route_count=route_count,
        administered_gyms=administered_gyms or [],
    )


def _administered_gyms_for_user(db: Session, user_id: UUID) -> list[Gym]:
    return (
        db.execute(
            select(Gym)
            .join(GymAdminMembership, GymAdminMembership.gym_id == Gym.id)
            .where(GymAdminMembership.user_id == user_id)
            .order_by(asc(Gym.city), asc(Gym.name))
        )
        .scalars()
        .all()
    )


@router.get("/users", response_model=AdminUserListResponse)
def list_users(
    q: Optional[str] = Query(None, description="模糊搜索：用户名 / 昵称"),
    role: Optional[UserRole] = Query(None, description="按角色过滤"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    base = select(User)
    count_q = select(func.count()).select_from(User)
    if q:
        like = f"%{q}%"
        cond = or_(User.username.ilike(like), User.nickname.ilike(like))
        base = base.where(cond)
        count_q = count_q.where(cond)
    if role is not None:
        base = base.where(User.role == role)
        count_q = count_q.where(User.role == role)

    total = db.execute(count_q).scalar_one()
    users = (
        db.execute(
            base.order_by(nulls_last(desc(User.last_seen_at)), desc(User.created_at))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )

    if not users:
        return AdminUserListResponse(items=[], total=int(total), page=page, page_size=page_size)

    user_ids = [u.id for u in users]
    gym_counts: dict = dict(
        db.execute(
            select(Gym.created_by_user_id, func.count(Gym.id))
            .where(Gym.created_by_user_id.in_(user_ids))
            .group_by(Gym.created_by_user_id)
        ).all()
    )
    route_counts: dict = dict(
        db.execute(
            select(Route.created_by_user_id, func.count(Route.id))
            .where(Route.created_by_user_id.in_(user_ids))
            .group_by(Route.created_by_user_id)
        ).all()
    )
    admin_rows = (
        db.execute(
            select(GymAdminMembership.user_id, Gym)
            .join(Gym, Gym.id == GymAdminMembership.gym_id)
            .where(GymAdminMembership.user_id.in_(user_ids))
            .order_by(asc(Gym.city), asc(Gym.name))
        )
        .all()
    )
    administered_by_user: dict[UUID, list[Gym]] = {}
    for user_id, gym in admin_rows:
        administered_by_user.setdefault(user_id, []).append(gym)

    items = [
        _to_item(
            u,
            int(gym_counts.get(u.id, 0)),
            int(route_counts.get(u.id, 0)),
            administered_by_user.get(u.id, []),
        )
        for u in users
    ]
    return AdminUserListResponse(
        items=items, total=int(total), page=page, page_size=page_size
    )


@router.patch("/users/{user_id}/role", response_model=AdminUserItem)
def update_user_role(
    user_id: UUID,
    payload: AdminUserRoleUpdate,
    me: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if me.id == user_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "不能修改自己的角色")

    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "用户不存在")

    if target.role == UserRole.admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "不允许修改管理员角色")

    if payload.role == UserRole.admin:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "仅支持在 normal / uploader 间切换")

    if payload.role == target.role:
        # 幂等：相同角色直接返回当前用户信息
        gym_count = db.execute(
            select(func.count(Gym.id)).where(Gym.created_by_user_id == target.id)
        ).scalar_one()
        route_count = db.execute(
            select(func.count(Route.id)).where(Route.created_by_user_id == target.id)
        ).scalar_one()
        administered_gyms = _administered_gyms_for_user(db, target.id)
        return _to_item(target, int(gym_count), int(route_count), administered_gyms)

    target.role = payload.role
    db.commit()
    db.refresh(target)

    gym_count = db.execute(
        select(func.count(Gym.id)).where(Gym.created_by_user_id == target.id)
    ).scalar_one()
    route_count = db.execute(
        select(func.count(Route.id)).where(Route.created_by_user_id == target.id)
    ).scalar_one()
    administered_gyms = _administered_gyms_for_user(db, target.id)
    return _to_item(target, int(gym_count), int(route_count), administered_gyms)


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: UUID,
    me: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if me.id == user_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "不能删除自己")

    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "用户不存在")

    if target.role == UserRole.admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "不允许删除管理员账号")

    from app.services.user_deletion import delete_user_account

    delete_user_account(db, target)
    return None


# ---------------------------------------------------------------------------
# 用户问题反馈
# ---------------------------------------------------------------------------


def _feedback_to_admin_item(row: SiteFeedback) -> AdminFeedbackItem:
    u = row.user
    return AdminFeedbackItem(
        id=row.id,
        status=row.status,
        category=row.category,
        subject=row.subject,
        body=row.body,
        created_at=row.created_at,
        updated_at=row.updated_at,
        created_by={
            "id": u.id,
            "username": u.username,
            "nickname": u.nickname,
            "avatar_url": u.avatar_url,
        },
    )


@router.get("/feedback", response_model=AdminFeedbackListResponse)
def list_feedback(
    status_: Optional[str] = Query(
        None,
        alias="status",
        pattern="^(open|resolved)$",
        description="open | resolved；缺省为全部",
    ),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    base = select(SiteFeedback)
    cnt = select(func.count()).select_from(SiteFeedback)
    if status_ == "open":
        base = base.where(SiteFeedback.status == FeedbackStatus.open)
        cnt = cnt.where(SiteFeedback.status == FeedbackStatus.open)
    elif status_ == "resolved":
        base = base.where(SiteFeedback.status == FeedbackStatus.resolved)
        cnt = cnt.where(SiteFeedback.status == FeedbackStatus.resolved)

    total = int(db.execute(cnt).scalar_one() or 0)
    if total == 0:
        return AdminFeedbackListResponse(
            items=[], total=0, page=page, page_size=page_size
        )

    rows = (
        db.execute(
            base.options(joinedload(SiteFeedback.user))
            .order_by(desc(SiteFeedback.created_at))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .unique()
        .all()
    )
    return AdminFeedbackListResponse(
        items=[_feedback_to_admin_item(r) for r in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.patch("/feedback/{feedback_id}", response_model=AdminFeedbackItem)
def update_feedback_status(
    feedback_id: UUID,
    payload: AdminFeedbackStatusUpdate,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = (
        db.execute(
            select(SiteFeedback)
            .where(SiteFeedback.id == feedback_id)
            .options(joinedload(SiteFeedback.user))
        )
        .unique()
        .scalar_one_or_none()
    )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "反馈不存在")
    row.status = FeedbackStatus(payload.status)
    db.commit()
    db.refresh(row)
    return _feedback_to_admin_item(row)


# ---------------------------------------------------------------------------
# 视觉服务（岩壁判别）运行时开关
# ---------------------------------------------------------------------------


def _vision_guard_settings_out(db: Session) -> AdminVisionGuardSettingsOut:
    admin_enabled = get_image_guard_admin_toggle(db)
    env_capable = image_guard_env_capable()
    return AdminVisionGuardSettingsOut(
        enabled=effective_image_guard_enabled(db),
        admin_enabled=admin_enabled,
        env_capable=env_capable,
        env_mode=settings.image_guard_mode,
    )


@router.get("/settings/vision-guard", response_model=AdminVisionGuardSettingsOut)
def get_vision_guard_settings(
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return _vision_guard_settings_out(db)


@router.patch("/settings/vision-guard", response_model=AdminVisionGuardSettingsOut)
def update_vision_guard_settings(
    payload: AdminVisionGuardSettingsUpdate,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if not image_guard_env_capable():
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "当前环境 IMAGE_GUARD_MODE=off，无法通过网页启用岩壁判别。"
            "请在运维配置中开启视觉服务后再切换。",
        )
    set_image_guard_admin_toggle(db, payload.enabled)
    return _vision_guard_settings_out(db)
