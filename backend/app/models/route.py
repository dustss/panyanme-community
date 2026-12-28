"""Route model. See §4.2 in 需求说明书.md."""
import enum
from datetime import datetime
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum as SQLEnum,
    Float,
    ForeignKey,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class Difficulty(str, enum.Enum):
    V0 = "V0"
    V1 = "V1"
    V2 = "V2"
    V3 = "V3"
    V4 = "V4"
    V5 = "V5"
    V6 = "V6"
    V7 = "V7"
    V8_PLUS = "V8+"


class HoldsColor(str, enum.Enum):
    red = "red"
    yellow = "yellow"
    blue = "blue"
    light_blue = "light_blue"
    dark_blue = "dark_blue"
    green = "green"
    black = "black"
    white = "white"
    purple = "purple"
    orange = "orange"
    pink = "pink"
    gray = "gray"


class RouteStatus(str, enum.Enum):
    """在架 / 归档（博物馆）。

    - ``active``：当前在架，默认可在线路浏览中看到
    - ``retired``：已归档——不在默认「在架」列表，但**不消失**；
      可在「往期」筛选、脑攀题库/博物馆中浏览与解题。
      归档由换线事件或人工 batch-status 触发，不再按年龄自动下架。
    """

    active = "active"
    retired = "retired"


class Route(Base, TimestampMixin):
    __tablename__ = "routes"

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid4
    )
    gym_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("gyms.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    difficulty: Mapped[Difficulty] = mapped_column(
        SQLEnum(
            Difficulty,
            name="difficulty_enum",
            values_callable=lambda x: [e.value for e in x],
        ),
        nullable=False,
        index=True,
    )
    setter_name: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    holds_color: Mapped[Optional[HoldsColor]] = mapped_column(
        SQLEnum(
            HoldsColor,
            name="holds_color_enum",
            values_callable=lambda x: [e.value for e in x],
        ),
        nullable=True,
    )
    status: Mapped[RouteStatus] = mapped_column(
        SQLEnum(
            RouteStatus,
            name="route_status_enum",
            values_callable=lambda x: [e.value for e in x],
        ),
        nullable=False,
        default=RouteStatus.active,
        index=True,
    )
    image_url: Mapped[str] = mapped_column(String(512), nullable=False)
    # 列表页缩略图（≤720px 宽 JPEG），上传时一并生成；老数据可能为空 -> 前端兜底用 image_url
    image_thumb_url: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    # 裁切后的岩壁参考图（岩点标注前、无高亮），供后续模型训练；老数据可为空
    source_image_url: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    source_image_thumb_url: Mapped[Optional[str]] = mapped_column(
        String(512), nullable=True
    )
    created_by_user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    # vision_service 上传时给出的「是否岩壁」CLIP 评分（0–1）。
    # 纯审计字段，不参与可见性决策；上传环节如果分数过低会直接 422 拦截，落盘的内容一律公开。
    image_review_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    image_review_model_version: Mapped[Optional[str]] = mapped_column(
        String(64), nullable=True
    )
    is_beginner_friendly: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    extra_image_urls: Mapped[list] = mapped_column(
        JSONB,
        nullable=False,
        server_default=text("'[]'::jsonb"),
    )
    # 逐岩点几何是否已人工复核（反推数据约 90% 准确，需过一遍才可用于脑攀出题）。
    # 为空表示未复核；只有已复核的线路才会进题库。
    holds_reviewed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    gym = relationship("Gym", back_populates="routes")
    created_by = relationship(
        "User", back_populates="routes", foreign_keys=[created_by_user_id]
    )
    interactions = relationship(
        "RouteUserInteraction",
        back_populates="route",
        cascade="all, delete-orphan",
    )
    holds = relationship(
        "RouteHold",
        back_populates="route",
        cascade="all, delete-orphan",
        order_by="RouteHold.ordinal",
    )
    solutions = relationship(
        "RouteSolution",
        back_populates="route",
        cascade="all, delete-orphan",
    )
