"""Crawler-facing SEO HTML for public pages."""
from __future__ import annotations

import html
import json
import re
from typing import Iterable, Sequence

from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.db import get_db
from app.models import Difficulty, Gym, Route, RouteStatus
from app.ratelimit import limiter, user_or_ip
from app.seo_utils import (
    DEFAULT_DESCRIPTION,
    DEFAULT_OG_IMAGE_PATH,
    GUIDES,
    GUIDES_BY_SLUG,
    SITE_NAME,
    absolute_url,
    beginner_friendly_path,
    city_from_slug,
    city_gyms_path,
    city_path,
    difficulty_path,
    gym_path,
    guide_path,
    parse_difficulty_slug,
    parse_uuid_prefix,
    route_path,
)

router = APIRouter()

_DESC_MAX = 220


def _truncate_plain(text: str, max_len: int = _DESC_MAX) -> str:
    t = re.sub(r"\s+", " ", (text or "").strip())
    if len(t) <= max_len:
        return t
    return t[: max_len - 1] + "…"


def _asset_url(site: str, path: str | None) -> str | None:
    if not path:
        return None
    if path.startswith(("http://", "https://")):
        return path
    return absolute_url(site, path)


def _site_verification_meta() -> str:
    rows: list[str] = []
    if settings.google_site_verification.strip():
        rows.append(
            f'<meta name="google-site-verification" content="{html.escape(settings.google_site_verification, quote=True)}" />'
        )
    if settings.bing_site_verification.strip():
        rows.append(
            f'<meta name="msvalidate.01" content="{html.escape(settings.bing_site_verification, quote=True)}" />'
        )
    if settings.baidu_site_verification.strip():
        rows.append(
            f'<meta name="baidu-site-verification" content="{html.escape(settings.baidu_site_verification, quote=True)}" />'
        )
    return "\n    ".join(rows)


def _json_ld_scripts(items: Sequence[dict]) -> str:
    if not items:
        return ""
    return "".join(
        f'\n    <script type="application/ld+json">{html.escape(json.dumps(item, ensure_ascii=False), quote=False)}</script>'
        for item in items
    )


def _body_link(site: str, path: str, label: str) -> str:
    href = html.escape(absolute_url(site, path), quote=True)
    text = html.escape(label)
    return f'<a href="{href}">{text}</a>'


def _ul(items: Iterable[str]) -> str:
    lis = "".join(f"<li>{item}</li>" for item in items)
    return f"<ul>{lis}</ul>"


def _breadcrumb_json_ld(site: str, items: Sequence[tuple[str, str]]) -> dict:
    return {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {
                "@type": "ListItem",
                "position": idx + 1,
                "name": name,
                "item": absolute_url(site, path),
            }
            for idx, (name, path) in enumerate(items)
        ],
    }


def _html_shell(
    *,
    title: str,
    description: str,
    canonical_path: str,
    body_html: str,
    og_image_path: str | None = None,
    json_ld: Sequence[dict] = (),
    status_code: int = 200,
) -> HTMLResponse:
    site = settings.public_site_url_normalized
    canonical_url = absolute_url(site, canonical_path)
    safe_title = html.escape(title, quote=True)
    safe_desc = html.escape(description, quote=True)
    safe_canon = html.escape(canonical_url, quote=True)
    safe_image = html.escape(_asset_url(site, og_image_path or DEFAULT_OG_IMAGE_PATH) or "", quote=True)
    verification_meta = _site_verification_meta()
    response = f"""<!DOCTYPE html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{safe_title}</title>
    <meta name="description" content="{safe_desc}" />
    <link rel="canonical" href="{safe_canon}" />
    <meta name="robots" content="index,follow" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="{safe_title}" />
    <meta property="og:description" content="{safe_desc}" />
    <meta property="og:url" content="{safe_canon}" />
    <meta property="og:site_name" content="{html.escape(SITE_NAME, quote=True)}" />
    <meta property="og:locale" content="zh_CN" />
    <meta property="og:image" content="{safe_image}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="{safe_title}" />
    <meta name="twitter:description" content="{safe_desc}" />
    <meta name="twitter:image" content="{safe_image}" />
    {verification_meta}{_json_ld_scripts(json_ld)}
  </head>
  <body>
    <main>
      {body_html}
    </main>
  </body>
</html>
"""
    return HTMLResponse(response, status_code=status_code)


def _home_city_rows(db: Session) -> list[tuple[str, int, int]]:
    rows = db.execute(
        select(
            Gym.city,
            func.count(func.distinct(Gym.id)).label("gym_count"),
            func.count(Route.id).label("route_count"),
        )
        .outerjoin(Route, (Route.gym_id == Gym.id) & (Route.status == RouteStatus.active))
        .group_by(Gym.city)
        .order_by(func.count(Route.id).desc(), func.count(func.distinct(Gym.id)).desc(), Gym.city.asc())
        .limit(12)
    ).all()
    return [(row[0], int(row[1] or 0), int(row[2] or 0)) for row in rows]


@router.get("/", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_home(request: Request, db: Session = Depends(get_db)):
    site = settings.public_site_url_normalized
    cities = _home_city_rows(db)
    city_items = _ul(
        f"{_body_link(site, city_path(city), city)} · {gym_count} 家岩馆 · {route_count} 条公开线路"
        for city, gym_count, route_count in cities
    )
    guide_items = _ul(_body_link(site, guide_path(guide.slug), guide.title) for guide in GUIDES)
    body = f"""
<h1>{SITE_NAME}</h1>
<p>{DEFAULT_DESCRIPTION}</p>
<p>公开页面优先按城市、岩馆、难度和新手友好线路组织，方便搜索引擎与用户都能理解站点结构。</p>
<section>
  <h2>热门城市入口</h2>
  {city_items}
</section>
<section>
  <h2>常用入口</h2>
  {_ul([
      _body_link(site, beginner_friendly_path(), "新手友好抱石线路"),
      _body_link(site, difficulty_path(Difficulty.V0), "V0 线路"),
      _body_link(site, difficulty_path(Difficulty.V1), "V1 线路"),
      _body_link(site, "/guides", "攀岩指南"),
  ])}
</section>
<section>
  <h2>攀岩指南</h2>
  {guide_items}
</section>
"""
    json_ld = [
        {
            "@context": "https://schema.org",
            "@type": "WebSite",
            "name": SITE_NAME,
            "url": absolute_url(site, "/"),
            "description": DEFAULT_DESCRIPTION,
        }
    ]
    return _html_shell(
        title=SITE_NAME,
        description=DEFAULT_DESCRIPTION,
        canonical_path="/",
        body_html=body,
        json_ld=json_ld,
    )


@router.get("/gyms/{gym_ref}", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_gym(request: Request, gym_ref: str, db: Session = Depends(get_db)):
    gym_id = parse_uuid_prefix(gym_ref)
    site = settings.public_site_url_normalized
    if gym_id is None:
        return _html_shell(
            title="岩馆未找到",
            description="该岩馆不存在或链接格式不正确。",
            canonical_path="/",
            body_html="<h1>岩馆未找到</h1><p>该岩馆不存在或已删除。</p>",
            status_code=404,
        )
    gym = (
        db.query(Gym)
        .options(joinedload(Gym.created_by))
        .filter(Gym.id == gym_id)
        .first()
    )
    if not gym:
        return _html_shell(
            title="岩馆未找到",
            description="该岩馆不存在或已删除。",
            canonical_path="/",
            body_html="<h1>岩馆未找到</h1><p>该岩馆不存在或已删除。</p>",
            status_code=404,
        )

    routes = db.scalars(
        select(Route)
        .where(Route.gym_id == gym.id)
        .order_by(desc(Route.created_at))
        .limit(10)
    ).all()
    active_routes = [route for route in routes if route.status == RouteStatus.active]
    difficulty_links = sorted({route.difficulty for route in active_routes}, key=lambda item: item.value)
    route_items = _ul(
        f"{_body_link(site, route_path(route, gym_name=gym.name), (route.title or '未命名线路'))} · {route.difficulty.value}"
        for route in routes
    )
    og_image = None
    if active_routes:
        og_image = active_routes[0].image_thumb_url or active_routes[0].image_url
    canonical_path = gym_path(gym)
    page_title = f"{gym.name} · {gym.city} · 攀岩线路"
    description = _truncate_plain(
        gym.description or f"{gym.city} 室内攀岩馆，查看馆内当前线路、公开 Beta 与热门难度。",
    )
    body = f"""
<h1>{html.escape(page_title)}</h1>
<p>{html.escape(description)}</p>
<p>地址：{html.escape(gym.address or gym.city)}</p>
<p>
  {_body_link(site, city_path(gym.city), f"{gym.city} 城市页")} ·
  {_body_link(site, city_gyms_path(gym.city), f"{gym.city} 全部岩馆")}
</p>
<section>
  <h2>馆内线路</h2>
  {route_items}
</section>
<section>
  <h2>常见难度入口</h2>
  {_ul(_body_link(site, difficulty_path(diff), diff.value) for diff in difficulty_links[:6])}
</section>
"""
    json_ld = [
        _breadcrumb_json_ld(site, [("首页", "/"), (f"{gym.city}攀岩", city_path(gym.city)), (gym.name, canonical_path)]),
        {
            "@context": "https://schema.org",
            "@type": "SportsActivityLocation",
            "name": gym.name,
            "address": gym.address or gym.city,
            "description": description,
            "url": absolute_url(site, canonical_path),
        },
    ]
    return _html_shell(
        title=page_title,
        description=description,
        canonical_path=canonical_path,
        body_html=body,
        og_image_path=og_image,
        json_ld=json_ld,
    )


@router.get("/routes/{route_ref}", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_route(request: Request, route_ref: str, db: Session = Depends(get_db)):
    route_id = parse_uuid_prefix(route_ref)
    site = settings.public_site_url_normalized
    if route_id is None:
        return _html_shell(
            title="线路未找到",
            description="该线路不存在或链接格式不正确。",
            canonical_path="/",
            body_html="<h1>线路未找到</h1><p>该线路不存在或已删除。</p>",
            status_code=404,
        )
    route = (
        db.query(Route)
        .options(joinedload(Route.gym), joinedload(Route.created_by))
        .filter(Route.id == route_id)
        .first()
    )
    if not route:
        return _html_shell(
            title="线路未找到",
            description="该线路不存在或已删除。",
            canonical_path="/",
            body_html="<h1>线路未找到</h1><p>该线路不存在或已删除。</p>",
            status_code=404,
        )
    gym = route.gym
    title = (route.title or "").strip() or "（未命名线路）"
    canonical_path = route_path(route, gym_name=gym.name if gym else None)
    page_title = f"{title} · {route.difficulty.value} · {gym.name if gym else '岩馆'}"
    description = _truncate_plain(
        route.description
        or f"{gym.name if gym else '岩馆'} · {gym.city if gym else ''} · 难度 {route.difficulty.value}"
    )
    related = []
    if gym:
        related = db.scalars(
            select(Route)
            .where(Route.gym_id == gym.id, Route.id != route.id)
            .order_by(desc(Route.created_at))
            .limit(6)
        ).all()
    body = f"""
<h1>{html.escape(page_title)}</h1>
<p>{html.escape(description)}</p>
<p>
  {_body_link(site, city_path(gym.city), f"{gym.city} 城市页") if gym else ""}
  {" · " if gym else ""}
  {_body_link(site, gym_path(gym), gym.name) if gym else ""}
</p>
<section>
  <h2>线路信息</h2>
  {_ul([
      f"难度：{html.escape(route.difficulty.value)}",
      f"岩点颜色：{html.escape(route.holds_color.value if route.holds_color else '-')}",
      f"定线员：{html.escape(route.setter_name or '-')}",
      f"状态：{'当前可攀' if route.status == RouteStatus.active else '已下架'}",
      f"新手友好：{'是' if route.is_beginner_friendly else '否'}",
  ])}
</section>
<section>
  <h2>同馆更多线路</h2>
  {_ul(
      f"{_body_link(site, route_path(item, gym_name=gym.name if gym else None), item.title or '未命名线路')} · {item.difficulty.value}"
      for item in related
  )}
</section>
"""
    json_ld = [
        _breadcrumb_json_ld(
            site,
            [
                ("首页", "/"),
                (f"{gym.city}攀岩", city_path(gym.city)) if gym else ("首页", "/"),
                (gym.name, gym_path(gym)) if gym else ("线路", canonical_path),
                (title, canonical_path),
            ],
        ),
        {
            "@context": "https://schema.org",
            "@type": "WebPage",
            "name": title,
            "description": description,
            "url": absolute_url(site, canonical_path),
            "primaryImageOfPage": _asset_url(site, route.image_thumb_url or route.image_url),
        },
    ]
    return _html_shell(
        title=page_title,
        description=description,
        canonical_path=canonical_path,
        body_html=body,
        og_image_path=route.image_thumb_url or route.image_url,
        json_ld=json_ld,
    )


@router.get("/city/{city_slug}", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_city(request: Request, city_slug: str, db: Session = Depends(get_db)):
    site = settings.public_site_url_normalized
    cities = db.scalars(select(Gym.city).distinct().order_by(Gym.city.asc())).all()
    city = city_from_slug(cities, city_slug)
    if not city:
        return _html_shell(
            title="城市页面未找到",
            description="该城市尚未收录公开岩馆。",
            canonical_path="/",
            body_html="<h1>城市页面未找到</h1><p>该城市尚未收录公开岩馆。</p>",
            status_code=404,
        )
    gyms = db.scalars(select(Gym).where(Gym.city == city).order_by(desc(Gym.created_at)).limit(12)).all()
    hot_routes = db.scalars(
        select(Route)
        .join(Gym, Gym.id == Route.gym_id)
        .options(joinedload(Route.gym))
        .where(Gym.city == city, Route.status == RouteStatus.active)
        .order_by(desc(Route.created_at))
        .limit(12)
    ).all()
    canonical_path = city_path(city)
    title = f"{city}室内攀岩馆与抱石线路"
    description = f"浏览 {city} 室内攀岩馆、热门抱石线路与新手友好路线，快速找到适合你的岩馆和练习入口。"
    body = f"""
<h1>{html.escape(title)}</h1>
<p>{html.escape(description)}</p>
<section>
  <h2>{html.escape(city)} 岩馆</h2>
  {_ul(_body_link(site, gym_path(gym), gym.name) for gym in gyms)}
</section>
<section>
  <h2>热门线路</h2>
  {_ul(
      f"{_body_link(site, route_path(route, gym_name=route.gym.name), route.title or '未命名线路')} · {route.difficulty.value}"
      for route in hot_routes
  )}
</section>
<p>{_body_link(site, city_gyms_path(city), f'查看 {city} 全部岩馆')}</p>
"""
    json_ld = [
        _breadcrumb_json_ld(site, [("首页", "/"), (f"{city}攀岩", canonical_path)]),
        {"@context": "https://schema.org", "@type": "CollectionPage", "name": title, "description": description},
    ]
    return _html_shell(
        title=title,
        description=description,
        canonical_path=canonical_path,
        body_html=body,
        json_ld=json_ld,
    )


@router.get("/city/{city_slug}/gyms", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_city_gyms(request: Request, city_slug: str, db: Session = Depends(get_db)):
    site = settings.public_site_url_normalized
    cities = db.scalars(select(Gym.city).distinct().order_by(Gym.city.asc())).all()
    city = city_from_slug(cities, city_slug)
    if not city:
        return _html_shell(
            title="城市岩馆列表未找到",
            description="该城市尚未收录公开岩馆。",
            canonical_path="/",
            body_html="<h1>城市岩馆列表未找到</h1><p>该城市尚未收录公开岩馆。</p>",
            status_code=404,
        )
    gyms = db.scalars(select(Gym).where(Gym.city == city).order_by(desc(Gym.created_at))).all()
    canonical_path = city_gyms_path(city)
    title = f"{city}攀岩馆列表"
    description = f"查看 {city} 已收录的室内攀岩馆，比较地址、简介与馆内线路。"
    body = f"""
<h1>{html.escape(title)}</h1>
<p>{html.escape(description)}</p>
{_ul(
    f"{_body_link(site, gym_path(gym), gym.name)} · {html.escape(gym.address or gym.city)}"
    for gym in gyms
)}
"""
    json_ld = [
        _breadcrumb_json_ld(site, [("首页", "/"), (f"{city}攀岩", city_path(city)), (title, canonical_path)]),
        {"@context": "https://schema.org", "@type": "CollectionPage", "name": title, "description": description},
    ]
    return _html_shell(
        title=title,
        description=description,
        canonical_path=canonical_path,
        body_html=body,
        json_ld=json_ld,
    )


@router.get("/difficulty/{difficulty_slug}", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_difficulty(request: Request, difficulty_slug: str, db: Session = Depends(get_db)):
    difficulty = parse_difficulty_slug(difficulty_slug)
    site = settings.public_site_url_normalized
    if difficulty is None:
        return _html_shell(
            title="难度页面未找到",
            description="该难度页面不存在。",
            canonical_path="/",
            body_html="<h1>难度页面未找到</h1><p>该难度页面不存在。</p>",
            status_code=404,
        )
    routes = db.scalars(
        select(Route)
        .join(Gym, Gym.id == Route.gym_id)
        .options(joinedload(Route.gym))
        .where(Route.difficulty == difficulty, Route.status == RouteStatus.active)
        .order_by(desc(Route.created_at))
        .limit(15)
    ).all()
    canonical_path = difficulty_path(difficulty)
    title = f"{difficulty.value} 抱石线路与室内攀岩参考"
    description = f"浏览 {difficulty.value} 抱石线路，查看对应岩馆、热门路线和公开 Beta，快速判断这个等级在不同岩馆的训练入口。"
    body = f"""
<h1>{html.escape(title)}</h1>
<p>{html.escape(description)}</p>
{_ul(
    f"{_body_link(site, route_path(route, gym_name=route.gym.name), route.title or '未命名线路')} · {html.escape(route.gym.name)}"
    for route in routes
)}
"""
    json_ld = [
        _breadcrumb_json_ld(site, [("首页", "/"), (f"{difficulty.value} 难度页", canonical_path)]),
        {"@context": "https://schema.org", "@type": "CollectionPage", "name": title, "description": description},
    ]
    return _html_shell(
        title=title,
        description=description,
        canonical_path=canonical_path,
        body_html=body,
        json_ld=json_ld,
    )


@router.get("/beginner-friendly", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_beginner_friendly(request: Request, db: Session = Depends(get_db)):
    site = settings.public_site_url_normalized
    routes = db.scalars(
        select(Route)
        .join(Gym, Gym.id == Route.gym_id)
        .options(joinedload(Route.gym))
        .where(Route.is_beginner_friendly.is_(True), Route.status == RouteStatus.active)
        .order_by(desc(Route.created_at))
        .limit(15)
    ).all()
    title = "新手友好抱石线路"
    description = "汇总当前公开的新手友好抱石线路，适合第一次去馆或正在从 V0-V2 建立基础动作的人快速筛选。"
    canonical_path = beginner_friendly_path()
    body = f"""
<h1>{html.escape(title)}</h1>
<p>{html.escape(description)}</p>
{_ul(
    f"{_body_link(site, route_path(route, gym_name=route.gym.name), route.title or '未命名线路')} · {route.difficulty.value} · {html.escape(route.gym.name)}"
    for route in routes
)}
"""
    json_ld = [
        _breadcrumb_json_ld(site, [("首页", "/"), (title, canonical_path)]),
        {"@context": "https://schema.org", "@type": "CollectionPage", "name": title, "description": description},
    ]
    return _html_shell(
        title=title,
        description=description,
        canonical_path=canonical_path,
        body_html=body,
        json_ld=json_ld,
    )


@router.get("/guides", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_guides_index(request: Request):
    site = settings.public_site_url_normalized
    title = "室内攀岩入门与训练指南"
    description = "收录适合新手和持续训练者的室内攀岩指南，包括第一次去抱石馆、V 级难度理解和同城选馆方法。"
    body = f"""
<h1>{html.escape(title)}</h1>
<p>{html.escape(description)}</p>
{_ul(_body_link(site, guide_path(guide.slug), guide.title) for guide in GUIDES)}
"""
    json_ld = [
        _breadcrumb_json_ld(site, [("首页", "/"), ("攀岩指南", "/guides")]),
        {"@context": "https://schema.org", "@type": "CollectionPage", "name": title, "description": description},
    ]
    return _html_shell(
        title=title,
        description=description,
        canonical_path="/guides",
        body_html=body,
        json_ld=json_ld,
    )


@router.get("/guides/{guide_slug}", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_guide_detail(request: Request, guide_slug: str):
    site = settings.public_site_url_normalized
    guide = GUIDES_BY_SLUG.get(guide_slug)
    if not guide:
        return _html_shell(
            title="指南未找到",
            description="该指南不存在。",
            canonical_path="/guides",
            body_html="<h1>指南未找到</h1><p>该指南不存在。</p>",
            status_code=404,
        )
    canonical_path = guide_path(guide.slug)
    body = f"""
<h1>{html.escape(guide.title)}</h1>
<p>{html.escape(guide.description)}</p>
<p>{_body_link(site, beginner_friendly_path(), "新手友好线路")} · {_body_link(site, difficulty_path(Difficulty.V0), "V0 入门线路")}</p>
"""
    json_ld = [
        _breadcrumb_json_ld(site, [("首页", "/"), ("攀岩指南", "/guides"), (guide.title, canonical_path)]),
        {
            "@context": "https://schema.org",
            "@type": "Article",
            "headline": guide.title,
            "description": guide.description,
            "url": absolute_url(site, canonical_path),
        },
    ]
    return _html_shell(
        title=f"{guide.title} | 室内攀岩指南",
        description=guide.description,
        canonical_path=canonical_path,
        body_html=body,
        json_ld=json_ld,
    )


@router.get("/plans/{plan_id}", response_class=HTMLResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def og_climbing_plan(request: Request, plan_id: str, db: Session = Depends(get_db)):
    from uuid import UUID

    from app.models.climbing_plan import ClimbingPlan
    from app.services.climbing_plan import time_slot_label

    site = settings.public_site_url_normalized
    try:
        pid = UUID(plan_id)
    except ValueError:
        return _html_shell(
            title="攀爬计划未找到",
            description="该攀爬计划不存在。",
            canonical_path="/",
            body_html="<h1>攀爬计划未找到</h1>",
            status_code=404,
        )
    plan = (
        db.query(ClimbingPlan)
        .options(joinedload(ClimbingPlan.user), joinedload(ClimbingPlan.gym))
        .filter(ClimbingPlan.id == pid)
        .first()
    )
    if not plan or not plan.gym:
        return _html_shell(
            title="攀爬计划未找到",
            description="该攀爬计划不存在或已结束。",
            canonical_path="/",
            body_html="<h1>攀爬计划未找到</h1>",
            status_code=404,
        )
    gym = plan.gym
    slot = time_slot_label(plan.time_slot)
    nickname = plan.user.nickname if plan.user else "岩友"
    title = f"{nickname} 计划在 {plan.plan_date} {slot} 去 {gym.name}"
    description = _truncate_plain(plan.note or f"{gym.city} · {gym.name} · {slot}")
    canonical_path = f"/plans/{plan.id}"
    body = f"""
<h1>{html.escape(title)}</h1>
<p>{html.escape(description)}</p>
<p>{_body_link(site, gym_path(gym), gym.name)} · {_body_link(site, city_path(gym.city), gym.city)}</p>
"""
    return _html_shell(
        title=title,
        description=description,
        canonical_path=canonical_path,
        body_html=body,
    )
