"""站点级 SEO：robots.txt、sitemap.xml。"""
from __future__ import annotations

from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, Request
from fastapi.responses import PlainTextResponse, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import Difficulty, Gym, Route, RouteStatus
from app.ratelimit import limiter, user_or_ip
from app.seo_utils import (
    GUIDES,
    absolute_url,
    beginner_friendly_path,
    city_gyms_path,
    city_path,
    difficulty_path,
    gym_path,
    guide_path,
    iso_lastmod,
    route_path,
)

router = APIRouter()


def _robots_disallow_all() -> bool:
    """dev 域名避免与生产重复收录；本地/生产默认允许。"""
    return "dev.climbing" in settings.public_site_url_normalized.lower()


def _append_url(lines: list[str], *, base: str, path: str, lastmod: str | None = None) -> None:
    loc = escape(absolute_url(base, path))
    if lastmod:
        lines.append(f"  <url><loc>{loc}</loc><lastmod>{escape(lastmod)}</lastmod></url>")
    else:
        lines.append(f"  <url><loc>{loc}</loc></url>")


@router.get("/robots.txt", response_class=PlainTextResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def robots_txt(request: Request) -> str:
    if _robots_disallow_all():
        return "User-agent: *\nDisallow: /\n"
    base = settings.public_site_url_normalized
    return f"User-agent: *\nDisallow:\n\nSitemap: {base}/sitemap.xml\n"


@router.get("/sitemap.xml")
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def sitemap_xml(request: Request, db: Session = Depends(get_db)) -> Response:
    if _robots_disallow_all():
        body = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n'
        )
        return Response(
            content=body,
            media_type="application/xml",
            headers={"Cache-Control": "public, max-age=600"},
        )

    base = settings.public_site_url_normalized
    lines: list[str] = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]

    latest_public_update = db.execute(select(func.max(Route.updated_at))).scalar_one_or_none()
    _append_url(lines, base=base, path="/", lastmod=iso_lastmod(latest_public_update))

    gyms = db.scalars(select(Gym).order_by(Gym.updated_at.desc(), Gym.id.asc())).all()
    for gym in gyms:
        _append_url(lines, base=base, path=gym_path(gym), lastmod=iso_lastmod(gym.updated_at))

    routes = db.scalars(
        select(Route).order_by(Route.updated_at.desc(), Route.id.asc())
    ).all()
    gym_by_id = {gym.id: gym for gym in gyms}
    for route in routes:
        gym = gym_by_id.get(route.gym_id)
        _append_url(
            lines,
            base=base,
            path=route_path(route, gym_name=gym.name if gym else None),
            lastmod=iso_lastmod(route.updated_at),
        )

    city_rows = db.execute(
        select(Gym.city, func.max(Gym.updated_at))
        .group_by(Gym.city)
        .order_by(Gym.city.asc())
    ).all()
    for city, updated_at in city_rows:
        _append_url(lines, base=base, path=city_path(city), lastmod=iso_lastmod(updated_at))
        _append_url(lines, base=base, path=city_gyms_path(city), lastmod=iso_lastmod(updated_at))

    for difficulty in Difficulty:
        updated_at = db.execute(
            select(func.max(Route.updated_at)).where(
                Route.difficulty == difficulty,
                Route.status == RouteStatus.active,
            )
        ).scalar_one_or_none()
        _append_url(
            lines,
            base=base,
            path=difficulty_path(difficulty),
            lastmod=iso_lastmod(updated_at),
        )

    beginner_updated = db.execute(
        select(func.max(Route.updated_at)).where(
            Route.is_beginner_friendly.is_(True),
            Route.status == RouteStatus.active,
        )
    ).scalar_one_or_none()
    _append_url(
        lines,
        base=base,
        path=beginner_friendly_path(),
        lastmod=iso_lastmod(beginner_updated),
    )

    _append_url(lines, base=base, path="/guides")
    _append_url(lines, base=base, path="/privacy")
    for guide in GUIDES:
        _append_url(
            lines,
            base=base,
            path=guide_path(guide.slug),
            lastmod=guide.updated_on.isoformat(),
        )

    lines.append("</urlset>")
    body = "\n".join(lines) + "\n"
    return Response(
        content=body,
        media_type="application/xml",
        headers={"Cache-Control": "public, max-age=600"},
    )
