from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime
from typing import Iterable, Optional
from urllib.parse import quote, unquote
from uuid import UUID

from app.models import Difficulty, Gym, Route

SITE_NAME = "攀岩么"
DEFAULT_DESCRIPTION = "按城市、岩馆、难度浏览与收藏室内抱石线路；完成、喜爱与评论。"
DEFAULT_OG_IMAGE_PATH = "/og-default.png"
UUID_PREFIX_RE = re.compile(
    r"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(?:-.+)?$"
)


@dataclass(frozen=True)
class GuideMeta:
    slug: str
    title: str
    description: str
    updated_on: date


GUIDES: tuple[GuideMeta, ...] = (
    GuideMeta(
        slug="first-time-bouldering",
        title="第一次去抱石馆前要准备什么",
        description="给第一次去室内抱石馆的新手准备的清单：装备、着装、热身、常见礼仪和如何挑选第一条线路。",
        updated_on=date(2026, 5, 27),
    ),
    GuideMeta(
        slug="v-grades-explained",
        title="V 级难度怎么选：V0 到 V8+ 代表什么",
        description="解释抱石 V 级难度的基本含义，以及新手如何在不同岩馆间理解 V0、V1、V2、V3 的差别。",
        updated_on=date(2026, 5, 27),
    ),
    GuideMeta(
        slug="how-to-compare-city-gyms",
        title="同城攀岩馆怎么选：看什么指标最有用",
        description="对比同一城市多家室内攀岩馆时，优先关注线路数量、难度覆盖、新手友好度、位置和公开 Beta 内容。",
        updated_on=date(2026, 5, 27),
    ),
)
GUIDES_BY_SLUG = {guide.slug: guide for guide in GUIDES}

DIFFICULTY_TO_SLUG: dict[Difficulty, str] = {
    Difficulty.V0: "v0",
    Difficulty.V1: "v1",
    Difficulty.V2: "v2",
    Difficulty.V3: "v3",
    Difficulty.V4: "v4",
    Difficulty.V5: "v5",
    Difficulty.V6: "v6",
    Difficulty.V7: "v7",
    Difficulty.V8_PLUS: "v8-plus",
}
SLUG_TO_DIFFICULTY = {slug: difficulty for difficulty, slug in DIFFICULTY_TO_SLUG.items()}


def slugify_segment(text: str) -> str:
    normalized = unicodedata.normalize("NFKC", text or "").strip().lower().replace("+", " plus ")
    chars: list[str] = []
    last_hyphen = False
    for ch in normalized:
        if ch.isalnum() or "\u4e00" <= ch <= "\u9fff":
            chars.append(ch)
            last_hyphen = False
            continue
        if ch in {" ", "-", "_", "/", "·", "."}:
            if not last_hyphen and chars:
                chars.append("-")
                last_hyphen = True
    return "".join(chars).strip("-") or "page"


def city_slug(city: str) -> str:
    return slugify_segment(city)


def city_path(city: str) -> str:
    return f"/city/{quote(city_slug(city), safe='')}"


def city_gyms_path(city: str) -> str:
    return f"{city_path(city)}/gyms"


def difficulty_slug(difficulty: Difficulty) -> str:
    return DIFFICULTY_TO_SLUG[difficulty]


def difficulty_path(difficulty: Difficulty) -> str:
    return f"/difficulty/{difficulty_slug(difficulty)}"


def parse_difficulty_slug(slug: str) -> Optional[Difficulty]:
    return SLUG_TO_DIFFICULTY.get((slug or "").strip().lower())


def beginner_friendly_path() -> str:
    return "/beginner-friendly"


def guide_path(slug: str) -> str:
    return f"/guides/{quote(slug, safe='')}"


def gym_path(gym: Gym) -> str:
    return f"/gyms/{gym.id}-{quote(slugify_segment(gym.name), safe='')}"


def route_path(route: Route, *, gym_name: str | None = None) -> str:
    title = (route.title or "").strip() or f"{gym_name or 'route'}-{route.difficulty.value}"
    return f"/routes/{route.id}-{quote(slugify_segment(title), safe='')}"


def parse_uuid_prefix(ref: str | None) -> Optional[UUID]:
    if not ref:
        return None
    matched = UUID_PREFIX_RE.match(unquote(ref).strip())
    if not matched:
        return None
    return UUID(matched.group(1))


def city_from_slug(cities: Iterable[str], slug: str | None) -> Optional[str]:
    if not slug:
        return None
    decoded = unquote(slug).strip()
    if not decoded:
        return None
    for city in cities:
        if city == decoded or city_slug(city) == decoded.lower():
            return city
    return None


def iso_lastmod(value: date | datetime | None) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    return value.isoformat()


def absolute_url(site: str, path: str) -> str:
    base = site.rstrip("/")
    suffix = path if path.startswith("/") else f"/{path}"
    return f"{base}{suffix}"
