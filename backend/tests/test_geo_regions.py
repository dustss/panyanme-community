"""Optional local region bundles and the remote fallback."""

from __future__ import annotations

import json

import pytest

from app.api import geo as geo_api


def _optional_region(code):
    data = geo_api._load_local_region_geojson(code)
    if data is None:
        pytest.skip("Operator-supplied GeoJSON is not bundled")
    return data



def test_local_region_geojson_dongguan_towns():
    data = _optional_region(441900)
    assert data is not None
    names = {f["properties"]["name"] for f in data["features"]}
    assert "东城街道" in names
    assert "虎门镇" in names
    assert len(data["features"]) >= 32


def test_local_region_geojson_zhongshan_towns():
    data = _optional_region(442000)
    assert data is not None
    names = {f["properties"]["name"] for f in data["features"]}
    assert "石岐街道" in names
    assert "坦洲镇" in names
    assert len(data["features"]) >= 23


def test_local_region_geojson_taiwan_counties():
    data = _optional_region(710000)
    assert data is not None
    names = {f["properties"]["name"] for f in data["features"]}
    assert "台北市" in names
    assert "高雄市" in names
    assert "澎湖县" in names
    assert len(data["features"]) >= 20
    assert all(f["properties"]["level"] == "county" for f in data["features"])


def test_fetch_region_geojson_uses_local_bundle(monkeypatch, tmp_path):
    monkeypatch.setattr(geo_api, "_REGION_DATA_DIR", tmp_path)
    sample = {"features": [{"properties": {"name": "长安镇"}}]}
    (tmp_path / "441900_full.json").write_text(json.dumps(sample))
    calls: list[str] = []

    def _fake_remote(adcode: int):
        calls.append("remote")
        return None

    monkeypatch.setattr(geo_api, "_fetch_remote_region_geojson", _fake_remote)
    monkeypatch.setattr(geo_api, "_region_geo_cache", {})

    data = geo_api._fetch_region_geojson(441900)
    assert calls == []
    assert any(f["properties"]["name"] == "长安镇" for f in data["features"])


def test_is_useful_region_payload_rejects_province_self_outline():
    parsed = {
        "features": [
            {
                "properties": {
                    "adcode": 710000,
                    "name": "台湾省",
                    "level": "province",
                }
            }
        ]
    }
    assert geo_api._is_useful_region_payload(710000, parsed) is False


def test_is_useful_region_payload_accepts_city_self_outline():
    parsed = {
        "features": [
            {
                "properties": {
                    "adcode": 460400,
                    "name": "儋州市",
                    "level": "city",
                }
            }
        ]
    }
    assert geo_api._is_useful_region_payload(460400, parsed) is True



def test_fetch_region_geojson_without_custom_data(monkeypatch, tmp_path):
    monkeypatch.setattr(geo_api, "_REGION_DATA_DIR", tmp_path)
    monkeypatch.setattr(geo_api, "_region_geo_cache", {})
    calls = []
    payload = {"features": [{"properties": {"name": "测试区"}}]}

    def fetch(code):
        calls.append(code)
        return payload

    monkeypatch.setattr(geo_api, "_fetch_remote_region_geojson", fetch)
    assert geo_api._fetch_region_geojson(100000) == payload
    assert geo_api._fetch_region_geojson(100000) == payload
    assert calls == [100000]
