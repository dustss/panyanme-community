"""岩馆白名单城市的省份归属，用于 IP 粗定位时校验「城市名 vs 省份」是否一致。"""

from __future__ import annotations

from app.gym_allowed_cities import GYM_CITIES_BY_PROVINCE

# 城市 -> 省份展示名（与 GYM_CITIES_BY_PROVINCE 一致）
CITY_TO_PROVINCE: dict[str, str] = {
    city: province for province, cities in GYM_CITIES_BY_PROVINCE for city in cities
}

# 省份/地区别名 -> 省份展示名（IP 库常见写法）
_PROVINCE_ALIASES: dict[str, str] = {
    "北京": "直辖市",
    "北京市": "直辖市",
    "beijing": "直辖市",
    "上海": "直辖市",
    "上海市": "直辖市",
    "shanghai": "直辖市",
    "天津": "直辖市",
    "天津市": "直辖市",
    "tianjin": "直辖市",
    "重庆": "直辖市",
    "重庆市": "直辖市",
    "chongqing": "直辖市",
    "江苏": "江苏省",
    "江苏省": "江苏省",
    "jiangsu": "江苏省",
    "浙江": "浙江省",
    "浙江省": "浙江省",
    "zhejiang": "浙江省",
    "广东": "广东省",
    "广东省": "广东省",
    "guangdong": "广东省",
    "广西": "广西壮族自治区",
    "广西壮族自治区": "广西壮族自治区",
    "guangxi": "广西壮族自治区",
    "四川": "四川省",
    "四川省": "四川省",
    "sichuan": "四川省",
    "云南": "云南省",
    "云南省": "云南省",
    "yunnan": "云南省",
    "湖北": "湖北省",
    "湖北省": "湖北省",
    "hubei": "湖北省",
    "湖南": "湖南省",
    "湖南省": "湖南省",
    "hunan": "湖南省",
    "陕西": "陕西省",
    "陕西省": "陕西省",
    "shaanxi": "陕西省",
    "辽宁": "辽宁省",
    "辽宁省": "辽宁省",
    "liaoning": "辽宁省",
    "山东": "山东省",
    "山东省": "山东省",
    "shandong": "山东省",
    "福建": "福建省",
    "福建省": "福建省",
    "fujian": "福建省",
    "河南": "河南省",
    "河南省": "河南省",
    "henan": "河南省",
    "安徽": "安徽省",
    "安徽省": "安徽省",
    "anhui": "安徽省",
    "吉林": "吉林省",
    "吉林省": "吉林省",
    "jilin": "吉林省",
    "黑龙江": "黑龙江省",
    "黑龙江省": "黑龙江省",
    "heilongjiang": "黑龙江省",
    "海南": "海南省",
    "海南省": "海南省",
    "hainan": "海南省",
    "贵州": "贵州省",
    "贵州省": "贵州省",
    "guizhou": "贵州省",
    "甘肃": "甘肃省",
    "甘肃省": "甘肃省",
    "gansu": "甘肃省",
    "内蒙古": "内蒙古自治区",
    "内蒙古自治区": "内蒙古自治区",
    "inner mongolia": "内蒙古自治区",
    "新疆": "新疆维吾尔自治区",
    "新疆维吾尔自治区": "新疆维吾尔自治区",
    "xinjiang": "新疆维吾尔自治区",
    "宁夏": "宁夏回族自治区",
    "宁夏回族自治区": "宁夏回族自治区",
    "ningxia": "宁夏回族自治区",
    "青海": "青海省",
    "青海省": "青海省",
    "qinghai": "青海省",
    "西藏": "西藏自治区",
    "西藏自治区": "西藏自治区",
    "tibet": "西藏自治区",
    "直辖市": "直辖市",
}


def normalize_province_hint(raw: str | None) -> str | None:
    """将 IP 库返回的 region / 省份字段对齐到白名单省份名。"""
    if not raw:
        return None
    key = raw.strip()
    if not key:
        return None
    if key in _PROVINCE_ALIASES:
        return _PROVINCE_ALIASES[key]
    lower = key.lower()
    if lower in _PROVINCE_ALIASES:
        return _PROVINCE_ALIASES[lower]
    for alias, province in _PROVINCE_ALIASES.items():
        if len(alias) >= 2 and alias in key:
            return province
    return None


def cities_in_province(province: str | None) -> frozenset[str] | None:
    if not province:
        return None
    for name, cities in GYM_CITIES_BY_PROVINCE:
        if name == province:
            return frozenset(cities)
    return None


def city_matches_province(city: str, province_hint: str | None) -> bool:
    """城市是否属于 IP 返回的省份；无省份提示时不做拦截。"""
    if not province_hint:
        return True
    expected = CITY_TO_PROVINCE.get(city)
    if expected is None:
        return True
    return expected == province_hint
