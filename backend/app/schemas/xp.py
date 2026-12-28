"""XP 即时反馈（嵌入写接口响应）。"""
from typing import List

from pydantic import BaseModel, Field


class XpAwardOut(BaseModel):
    granted: bool
    delta: int
    total: int
    old_level: int
    new_level: int
    leveled_up: bool
    new_cosmetic_keys: List[str] = Field(default_factory=list)
