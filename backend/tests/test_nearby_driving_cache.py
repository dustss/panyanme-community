from app.services.nearby_driving_cache import make_nearby_driving_cache_key


def test_nearby_driving_cache_key_grid():
    # 3 位小数网格：约 110m 内视为同格
    a = make_nearby_driving_cache_key(31.2304, 121.4737, max_duration_s=3600)
    b = make_nearby_driving_cache_key(31.2305, 121.4738, max_duration_s=3600)
    c = make_nearby_driving_cache_key(31.24, 121.48, max_duration_s=3600)
    assert a == b
    assert a != c
