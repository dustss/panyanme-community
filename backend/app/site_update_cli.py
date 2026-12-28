"""CLI to publish site update announcements (run inside backend container).

用法：
  python -m app.site_update_cli publish --title "标题" --body "更新说明"
  python -m app.site_update_cli publish --title "标题" --body-file /path/to/body.md --version 9032cab
"""
from __future__ import annotations

import argparse
import sys

from app.db import SessionLocal
from app.services.site_update_service import publish_site_update


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Publish site update to all users")
    sub = parser.add_subparsers(dest="cmd", required=True)

    pub = sub.add_parser("publish", help="Create announcement and notify all users")
    pub.add_argument("--title", required=True, help="Announcement title")
    pub.add_argument("--body", default="", help="Announcement body text")
    pub.add_argument("--body-file", default="", help="Read body from file")
    pub.add_argument("--version", default="", help="Optional version label (git sha, date, etc.)")
    pub.add_argument(
        "--publisher",
        default="",
        help="Admin username as publisher (optional; defaults to no publisher)",
    )

    args = parser.parse_args(argv)
    if args.cmd != "publish":
        parser.print_help()
        sys.exit(2)

    body = args.body
    if args.body_file:
        with open(args.body_file, encoding="utf-8") as f:
            body = f.read()
    body = body.strip()
    if not body:
        raise SystemExit("body is required (--body or --body-file)")

    publisher_id = None
    db = SessionLocal()
    try:
        if args.publisher:
            from sqlalchemy import select

            from app.models import User

            user = db.execute(
                select(User).where(User.username == args.publisher)
            ).scalar_one_or_none()
            if user is None:
                raise SystemExit(f"user not found: {args.publisher}")
            publisher_id = user.id

        announcement, count = publish_site_update(
            db,
            title=args.title.strip(),
            body=body,
            version_label=args.version.strip() or None,
            publisher_id=publisher_id,
        )
        print(f"published id={announcement.id} recipients={count}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
