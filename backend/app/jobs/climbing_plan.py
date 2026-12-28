"""Expire stale climbing plans and send pre-start reminders."""
from __future__ import annotations

import logging

from app.db import SessionLocal
from app.services.climbing_plan import expire_stale_plans, send_plan_reminders

log = logging.getLogger("indoorclimbing.climbing_plan_jobs")


def run_climbing_plan_jobs_once() -> tuple[int, int]:
    with SessionLocal() as db:
        expired = expire_stale_plans(db)
        reminded = send_plan_reminders(db)
        db.commit()
    return expired, reminded
