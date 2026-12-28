"""Many-to-many: users who can manage a specific gym (routes, beta, metadata)."""
from uuid import UUID

from sqlalchemy import ForeignKey, Index, PrimaryKeyConstraint
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class GymAdminMembership(Base):
    __tablename__ = "gym_admin_memberships"
    __table_args__ = (
        PrimaryKeyConstraint("gym_id", "user_id"),
        Index("ix_gym_admin_memberships_user_id", "user_id"),
    )

    gym_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("gyms.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )

    gym = relationship("Gym", back_populates="admin_memberships")
    user = relationship("User", back_populates="gym_admin_memberships")
