"""用户提交的脑攀解法（虚拟 beta）。

`moves` 是有序的四肢动作序列，每一步形如 `{"limb": "LH", "hold": 3}`，
`hold` 引用 `route_holds.ordinal`（而非主键），这样岩点复核重建后旧解法依然可读。
"""
import enum
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    Enum as SQLEnum,
    ForeignKey,
    Integer,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class Limb(str, enum.Enum):
    LH = "LH"  # 左手
    RH = "RH"  # 右手
    LF = "LF"  # 左脚
    RF = "RF"  # 右脚


class RouteSolution(Base, TimestampMixin):
    """每人每线路可有多条脑攀解法（多次提交各自独立进时间线）。"""

    __tablename__ = "route_solutions"

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid4
    )
    route_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("routes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    moves: Mapped[list] = mapped_column(JSONB, nullable=False)
    # 冗余存一份步数，排序与分布统计不必展开 JSONB
    move_count: Mapped[int] = mapped_column(Integer, nullable=False)
    # 解题耗时，限时模式与「秒解」成就用；非限时模式可为空
    duration_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # 提交时该用户是否已实际完攀这条线路。共识加权时真实完攀者的解法权重更高。
    from_completer: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    # 标准体型 + 二维岩壁估算分；旧记录可空，读取时懒回填
    feasibility_score: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    stability_score: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    intensity_score: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    route = relationship("Route", back_populates="solutions")
    user = relationship("User")
