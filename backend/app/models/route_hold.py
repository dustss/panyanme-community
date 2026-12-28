"""线路的逐岩点几何。脑攀（虚拟解题）玩法的基础数据。

坐标一律归一化到 0–1（相对线路主图宽高），这样缩略图、原图、不同 DPR 的画布都能直接用，
不必随图片分辨率变化重新换算。
"""
import enum
from typing import Optional
from uuid import UUID, uuid4

from sqlalchemy import Enum as SQLEnum, Float, ForeignKey, Integer, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB, UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class HoldRole(str, enum.Enum):
    normal = "normal"
    start = "start"
    finish = "finish"


class HoldSource(str, enum.Enum):
    """岩点几何的来源，决定可信度与是否需要人工复核。"""

    sam = "sam"  # 上传时 SAM 交互选区直接落库，最可信
    recovered = "recovered"  # 从 image_url 与 source_image_url 差分反推的历史数据
    manual = "manual"  # 人工标注或修正过


class RouteHold(Base, TimestampMixin):
    __tablename__ = "route_holds"
    __table_args__ = (
        UniqueConstraint("route_id", "ordinal", name="uq_route_holds_route_ordinal"),
    )

    id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), primary_key=True, default=uuid4
    )
    route_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("routes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # 线路内稳定序号（自下而上）。解法用 ordinal 引用岩点，重新复核时不会因为主键变化而失效。
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)

    # 外轮廓，归一化后的 [[x, y], ...]；前端用它做命中测试与描边
    polygon: Mapped[list] = mapped_column(JSONB, nullable=False)
    # 质心，画肢体标记与起手热力图用
    cx: Mapped[float] = mapped_column(Float, nullable=False)
    cy: Mapped[float] = mapped_column(Float, nullable=False)
    # 归一化包围盒，命中测试的粗筛
    bbox_x: Mapped[float] = mapped_column(Float, nullable=False)
    bbox_y: Mapped[float] = mapped_column(Float, nullable=False)
    bbox_w: Mapped[float] = mapped_column(Float, nullable=False)
    bbox_h: Mapped[float] = mapped_column(Float, nullable=False)
    area_frac: Mapped[float] = mapped_column(Float, nullable=False)

    role: Mapped[HoldRole] = mapped_column(
        SQLEnum(
            HoldRole,
            name="hold_role_enum",
            values_callable=lambda x: [e.value for e in x],
        ),
        nullable=False,
        default=HoldRole.normal,
        server_default=HoldRole.normal.value,
    )
    source: Mapped[HoldSource] = mapped_column(
        SQLEnum(
            HoldSource,
            name="hold_source_enum",
            values_callable=lambda x: [e.value for e in x],
        ),
        nullable=False,
        default=HoldSource.sam,
        server_default=HoldSource.sam.value,
    )
    # SAM 原始 RLE（{width,height,bbox,counts}）。polygon 已够玩法使用，
    # 这里保留精确掩码供后续训练与重新生成轮廓；反推来的历史数据可为空。
    rle: Mapped[Optional[dict]] = mapped_column(JSONB, nullable=True)

    route = relationship("Route", back_populates="holds")
