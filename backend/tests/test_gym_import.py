"""岩馆导入过滤与城市规范化单元测试。"""
from decimal import Decimal

from app.gym_city_normalize import normalize_city_from_baidu
from app.services.gym_import import classify_poi, dedupe_import_rows, GymImportRow


def test_normalize_city_from_baidu():
    assert normalize_city_from_baidu("北京市", "") == "北京"
    assert normalize_city_from_baidu("", "上海市徐汇区漕溪北路") == "上海"


def test_classify_poi_pass():
    status, reason = classify_poi("岩时攀岩馆", "北京市朝阳区", "", "攀岩馆")
    assert status == "pass"
    assert "攀岩" in reason


def test_classify_poi_reject():
    status, _ = classify_poi("某某户外拓展训练基地", "郊区", "", "攀岩馆")
    assert status == "reject"


def test_dedupe_by_uid():
    a = GymImportRow(
        selected="yes",
        filter_status="pass",
        filter_reason="",
        baidu_uid="uid1",
        name="A馆",
        city="北京",
        province="",
        area="",
        address="",
        latitude="39.900000",
        longitude="116.400000",
        tag="",
        search_query="攀岩馆",
        search_region="北京",
    )
    b = GymImportRow(
        selected="yes",
        filter_status="pass",
        filter_reason="",
        baidu_uid="uid1",
        name="A馆分店",
        city="北京",
        province="",
        area="",
        address="",
        latitude="39.900001",
        longitude="116.400001",
        tag="",
        search_query="抱石馆",
        search_region="北京",
    )
    out = dedupe_import_rows([a, b])
    assert len(out) == 1


def test_normalize_gym_coords_quantize():
    from app.services.gym_uniqueness import normalize_gym_coords

    lat, lon = normalize_gym_coords(Decimal("39.9000001"), Decimal("116.4000009"))
    assert str(lat) == "39.900000"
    assert "." in str(lon) and len(str(lon).split(".")[1]) <= 6
