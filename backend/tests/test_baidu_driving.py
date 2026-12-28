"""百度驾车算路响应解析。"""
from app.baidu_driving import parse_geoconv_result, parse_routematrix_driving_result


def test_parse_geoconv_result_ok():
    data = {"status": 0, "result": [{"x": 121.4737, "y": 31.2304}]}
    r = parse_geoconv_result(data)
    assert r == (31.2304, 121.4737)


def test_parse_geoconv_result_fail():
    assert parse_geoconv_result({"status": 1}) is None


def test_parse_routematrix_driving_result_ok():
    data = {
        "status": 0,
        "result": [
            {
                "distance": {"value": 5200, "text": "5.2公里"},
                "duration": {"value": 900, "text": "15分钟"},
            },
            {
                "distance": {"value": 12000, "text": "12公里"},
                "duration": {"value": 4200, "text": "1.2小时"},
            },
        ],
    }
    legs = parse_routematrix_driving_result(data, expected_legs=2)
    assert legs is not None
    assert legs[0].duration_s == 900
    assert legs[0].distance_m == 5200
    assert legs[1].duration_s == 4200


def test_parse_routematrix_driving_result_wrong_count():
    data = {"status": 0, "result": [{"duration": {"value": 1}, "distance": {"value": 1}}]}
    assert parse_routematrix_driving_result(data, expected_legs=2) is None
