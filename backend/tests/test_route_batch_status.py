from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy.dialects import postgresql

from app.api import routes as routes_mod
from app.models import RouteStatus, User, UserRole


def _compiled_conditions_sql(*conditions) -> str:
    sql_parts = [
        str(cond.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))
        for cond in conditions
    ]
    return " AND ".join(" ".join(part.split()) for part in sql_parts)


def test_build_batch_route_status_conditions_includes_uploaded_before_cutoff():
    user = User(
        id=uuid4(),
        username="tester",
        nickname="Tester",
        role=UserRole.admin,
    )
    cutoff = datetime(2026, 8, 11, 9, 30, tzinfo=timezone.utc)

    conditions = routes_mod._build_batch_route_status_conditions(
        gym_id=uuid4(),
        from_status=RouteStatus.active,
        uploaded_before=cutoff,
        user=user,
        db=None,
    )

    compiled = _compiled_conditions_sql(*conditions)
    assert "routes.created_at <" in compiled
    assert "2026-08-11 09:30:00+00:00" in compiled
    assert "routes.status =" in compiled


def test_build_batch_route_status_conditions_limits_non_admin_to_owned_routes(monkeypatch):
    user = User(
        id=uuid4(),
        username="tester",
        nickname="Tester",
        role=UserRole.uploader,
    )
    monkeypatch.setattr(routes_mod, "user_is_gym_admin", lambda db, user_id, gym_id: False)

    conditions = routes_mod._build_batch_route_status_conditions(
        gym_id=uuid4(),
        from_status=None,
        uploaded_before=None,
        user=user,
        db=None,
    )

    compiled = _compiled_conditions_sql(*conditions)
    assert "routes.created_by_user_id =" in compiled
