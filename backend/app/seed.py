"""Idempotent seed: 3 role users + sample gyms / routes.

Runs on startup if AUTO_SEED=true and DB has no users yet (see app.main).
Manual run:  python -m app.seed
"""
from __future__ import annotations

import os

from sqlalchemy import select

from app.db import SessionLocal
from app.models import (
    Difficulty,
    Gym,
    GymAdminMembership,
    HoldsColor,
    Route,
    RouteStatus,
    User,
    UserRole,
)
from app.security import hash_password


SEED_USERS = [
    dict(
        username="demo_admin",
        nickname="Demo admin",
        role=UserRole.admin,
    ),
    dict(
        username="guanzhang",
        nickname="馆长",
        role=UserRole.uploader,
    ),
    dict(
        username="xiaobai",
        nickname="小白",
        role=UserRole.normal,
    ),
]


SEED_GYMS = [
    dict(
        name="阳朔攀岩馆",
        city="桂林",
        description="阳朔本地老牌室内抱石馆，靠近月亮山。",
        latitude=24.7765,
        longitude=110.4951,
        address="广西桂林阳朔县示范路 1 号",
    ),
    dict(
        name="岩时 Climbing - 望京店",
        city="北京",
        description="北京望京区域综合抱石 + 顶绳馆。",
        latitude=39.9970,
        longitude=116.4828,
        address="北京市朝阳区望京街 9 号",
    ),
    dict(
        name="岩舞空间 - 徐汇店",
        city="上海",
        description="上海老牌岩馆，以高质量定线和强抱石区出名。",
        latitude=31.1880,
        longitude=121.4365,
        address="上海市徐汇区漕溪北路 1 号",
    ),
]


SEED_ROUTES = [
    dict(
        gym_index=0, title="月亮线", difficulty=Difficulty.V3,
        setter_name="阿飞", holds_color=HoldsColor.red,
        description="线路介绍：起手到中段大动作侧拉。\n难点提示：第三个动态要稳。\nBeta 参考：右脚蹬大点借力。",
        image_placeholder="route_1.png",
    ),
    dict(
        gym_index=0, title="桂林山水", difficulty=Difficulty.V4,
        setter_name="阿飞", holds_color=HoldsColor.blue,
        description="技术性慢攻路线，注重身体重心控制。",
        image_placeholder="route_2.png",
    ),
    dict(
        gym_index=0, title="拆迁线", difficulty=Difficulty.V2,
        setter_name="老王", holds_color=HoldsColor.yellow,
        description="练习起步动作的入门线路。",
        image_placeholder="route_3.png",
        status=RouteStatus.retired,
    ),
    dict(
        gym_index=1, title="望京飞跃", difficulty=Difficulty.V5,
        setter_name="Tom", holds_color=HoldsColor.black,
        description="动态飞跃，需要爆发力。",
        image_placeholder="route_4.png",
    ),
    dict(
        gym_index=1, title="夜雨北京", difficulty=Difficulty.V6,
        setter_name="Tom", holds_color=HoldsColor.purple,
        description="复合岩点序列，考验阅读能力。",
        image_placeholder="route_5.png",
    ),
    dict(
        gym_index=2, title="梧桐道", difficulty=Difficulty.V1,
        setter_name="LeeLee", holds_color=HoldsColor.green,
        description="新手友好路线。",
        image_placeholder="route_6.png",
    ),
    dict(
        gym_index=2, title="徐家汇之手", difficulty=Difficulty.V7,
        setter_name="LeeLee", holds_color=HoldsColor.orange,
        description="高难度小点线路，对指力要求高。",
        image_placeholder="route_7.png",
    ),
    dict(
        gym_index=2, title="霞光", difficulty=Difficulty.V8_PLUS,
        setter_name="ChenZ", holds_color=HoldsColor.pink,
        description="比赛级别难度，强力 + 协调。",
        image_placeholder="route_8.png",
    ),
]


def run_seed_if_empty() -> None:
    """Idempotent seed.

    - Ensures the 3 seed users exist (matching role + password hash).
    - If gyms table is empty, also seeds 3 demo gyms + 8 demo routes.
    - Safe to call repeatedly on every startup.
    """
    from app.config import settings
    password = os.environ.get("DEMO_PASSWORD", "")
    if settings.env != "dev" or len(password) < 12:
        raise RuntimeError("Seeding requires ENV=dev and a local DEMO_PASSWORD of 12+ characters.")
    db = SessionLocal()
    try:
        users: dict[str, User] = {}
        for u in SEED_USERS:
            existing = db.execute(
                select(User).where(User.username == u["username"])
            ).scalar_one_or_none()
            if existing is None:
                existing = User(
                    username=u["username"],
                    nickname=u["nickname"],
                    password_hash=hash_password(password),
                    role=u["role"],
                )
                db.add(existing)
            users[u["username"]] = existing
        db.flush()

        uploader = users["guanzhang"]

        any_gym = db.execute(select(Gym).limit(1)).scalar_one_or_none()
        if any_gym is None:
            gyms = []
            for g in SEED_GYMS:
                gym = Gym(
                    name=g["name"],
                    city=g["city"],
                    description=g.get("description"),
                    latitude=g.get("latitude"),
                    longitude=g.get("longitude"),
                    address=g.get("address"),
                    created_by_user_id=uploader.id,
                )
                db.add(gym)
                gyms.append(gym)
            db.flush()

            for gym in gyms:
                db.add(GymAdminMembership(gym_id=gym.id, user_id=gym.created_by_user_id))

            for r in SEED_ROUTES:
                gym = gyms[r["gym_index"]]
                route = Route(
                    gym_id=gym.id,
                    title=r.get("title"),
                    description=r.get("description"),
                    difficulty=r["difficulty"],
                    setter_name=r.get("setter_name"),
                    holds_color=r.get("holds_color"),
                    status=r.get("status", RouteStatus.active),
                    image_url="/app-icon.png",
                    image_thumb_url="/app-icon.png",
                    created_by_user_id=uploader.id,
                )
                db.add(route)

        db.commit()
    finally:
        db.close()


if __name__ == "__main__":
    run_seed_if_empty()
    print("seed done")
