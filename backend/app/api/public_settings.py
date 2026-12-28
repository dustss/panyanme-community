"""Public runtime settings (no auth required)."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.schemas.site_settings import PublicRuntimeSettingsOut
from app.services.site_runtime_settings import effective_image_guard_enabled

router = APIRouter()


@router.get("/runtime-settings", response_model=PublicRuntimeSettingsOut)
def get_public_runtime_settings(db: Session = Depends(get_db)) -> PublicRuntimeSettingsOut:
    return PublicRuntimeSettingsOut(
        image_guard_enabled=effective_image_guard_enabled(db),
    )
