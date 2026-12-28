"""Beta 分享统计：文字或非空且 ready 的 Beta 媒体任一即计为一条 Beta。"""
from __future__ import annotations

from typing import Optional

from sqlalchemy import and_, exists, func, or_, select

from app.models import RouteUserInteraction
from app.models.beta_media import BetaMediaAsset, BetaMediaStatus


def is_visible_beta_share(*, comment: Optional[str], has_ready_media: bool) -> bool:
    """与 DB 侧 `interaction_has_visible_beta` 一致的纯函数，便于单测。"""
    return bool((comment or "").strip()) or has_ready_media


def interaction_has_visible_beta():
    """RouteUserInteraction 行是否应计入 Beta 条数（列表/详情/评论列表共用）。"""
    has_text = and_(
        RouteUserInteraction.comment.isnot(None),
        func.length(func.trim(RouteUserInteraction.comment)) > 0,
    )
    has_ready_media = exists(
        select(1)
        .select_from(BetaMediaAsset)
        .where(
            BetaMediaAsset.route_id == RouteUserInteraction.route_id,
            BetaMediaAsset.user_id == RouteUserInteraction.user_id,
            BetaMediaAsset.status == BetaMediaStatus.ready,
        )
    )
    return or_(has_text, has_ready_media)
