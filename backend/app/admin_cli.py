"""一次性创建/重置 admin 账号的小工具，生产关闭 AUTO_SEED 后使用。

用法（容器内）：
    docker compose exec backend python -m app.admin_cli create-admin <username> <password>
    docker compose exec backend python -m app.admin_cli reset-password <username> <password>

只在初始化或紧急救援时使用。日常账号管理走 admin 角色或后续运营后台。
"""
from __future__ import annotations

import sys

from sqlalchemy import select

from app.db import SessionLocal
from app.models import User, UserRole
from app.security import hash_password


def _usage() -> None:
    print("usage:")
    print("  python -m app.admin_cli create-admin <username> <password>")
    print("  python -m app.admin_cli reset-password <username> <password>")


def create_admin(username: str, password: str) -> None:
    if len(password) < 8 or not (any(c.isalpha() for c in password) and any(c.isdigit() for c in password)):
        raise SystemExit("密码至少 8 位，且必须同时包含字母和数字")
    db = SessionLocal()
    try:
        existing = db.execute(select(User).where(User.username == username)).scalar_one_or_none()
        if existing is not None:
            raise SystemExit(f"用户名 {username} 已存在")
        user = User(
            username=username,
            nickname=username,
            password_hash=hash_password(password),
            role=UserRole.admin,
        )
        db.add(user)
        db.commit()
        print(f"created admin: {username}")
    finally:
        db.close()


def reset_password(username: str, password: str) -> None:
    if len(password) < 8 or not (any(c.isalpha() for c in password) and any(c.isdigit() for c in password)):
        raise SystemExit("密码至少 8 位，且必须同时包含字母和数字")
    db = SessionLocal()
    try:
        user = db.execute(select(User).where(User.username == username)).scalar_one_or_none()
        if user is None:
            raise SystemExit(f"用户名 {username} 不存在")
        user.password_hash = hash_password(password)
        db.commit()
        print(f"password reset: {username}")
    finally:
        db.close()


def main(argv: list[str]) -> None:
    if len(argv) < 4:
        _usage()
        sys.exit(2)
    cmd, username, password = argv[1], argv[2], argv[3]
    if cmd == "create-admin":
        create_admin(username, password)
    elif cmd == "reset-password":
        reset_password(username, password)
    else:
        _usage()
        sys.exit(2)


if __name__ == "__main__":
    main(sys.argv)
