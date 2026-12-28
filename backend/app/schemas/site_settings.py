from pydantic import BaseModel, Field


class PublicRuntimeSettingsOut(BaseModel):
    """Public read-only runtime flags for upload / editor flows."""

    image_guard_enabled: bool = Field(
        description="岩壁 CLIP 判别是否生效（环境变量 on 且 admin 未关闭）"
    )


class AdminVisionGuardSettingsOut(BaseModel):
    """Admin view of vision image-guard toggle."""

    enabled: bool = Field(description="当前是否启用岩壁判别（有效值）")
    admin_enabled: bool = Field(description="admin 开关在库中的值")
    env_capable: bool = Field(
        description="环境是否具备视觉判别能力（IMAGE_GUARD_MODE=on）"
    )
    env_mode: str = Field(description="IMAGE_GUARD_MODE 环境变量值")


class AdminVisionGuardSettingsUpdate(BaseModel):
    enabled: bool
