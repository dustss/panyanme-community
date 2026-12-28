"""岩馆关注（无 DB）。"""
from app.models.user_gym_favorite import UserGymFavorite


def test_gym_favorite_table_has_unique_user_gym():
    names = {c.name for c in UserGymFavorite.__table_args__ if hasattr(c, "name")}
    assert "uq_user_gym_favorites_user_gym" in names
