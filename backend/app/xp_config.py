"""XP 数值、等级门槛与里程碑奖励（纯配置，便于调参与单测）。"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID

# 单次行为基础 XP（与 dedupe 策略配合，避免重复刷）
XP_ROUTE_CREATED = 25
XP_GYM_CREATED = 40
XP_ROUTE_COMPLETED_FIRST = 12
XP_ROUTE_TRIED_FIRST = 6
XP_ROUTE_BETA_FIRST = 15
XP_GYM_CHECK_IN = 10
XP_GYM_CHECK_IN_ONSITE_BONUS = 10
XP_CHALLENGE_COMPLETED = 50
XP_ONBOARDING_TASK = 10  # 每项新手任务首次完成时立刻发放
XP_ONBOARDING_COMPLETE = 0  # 全部完成后手动结束引导，不再额外发放（经验已在各任务完成时结算）

# 每日 UTC 0 点起算：用户当日从「账本」累计获得的经验上限（含本条请求）。
# 0 = 不限制。用于防止多类行为叠加刷分；与「创建岩馆/线路按日 dedupe」配合。
XP_DAILY_TOTAL_CAP = 300

# 等级 1..MAX_LEVEL；THRESHOLD_LEVEL_MIN_XP[L] = 达到等级 L 所需的累计最低总 XP
MAX_LEVEL = 20
THRESHOLD_LEVEL_MIN_XP: list[int] = [
    0,  # pad index 0
    0,
    40,
    100,
    190,
    320,
    500,
    750,
    1100,
    1600,
    2200,
    3000,
    4000,
    5200,
    6600,
    8200,
    10000,
    12000,
    14500,
    17500,
    21000,
]

# 头像相框 catalog（key → 展示名）；与前端 cosmetics.ts 手工同步
FRAME_CATALOG: dict[str, str] = {
    "frame_chalk": "灵粉启蒙框",
    "frame_bronze": "青铜法阵框",
    "frame_copper": "赤焰灵纹框",
    "frame_jade": "碧玉护心框",
    "frame_coral": "赤霞珊瑚框",
    "frame_sapphire": "沧海星砂框",
    "frame_silver": "月华银轮框",
    "frame_amethyst": "紫府灵晶框",
    "frame_ruby": "朱雀焰羽框",
    "frame_emerald": "青木长生框",
    "frame_gold": "金阙天光框",
    "frame_aurora": "极光流云框",
    "frame_glacier": "玄冰琉璃框",
    "frame_volcano": "熔岩业火框",
    "frame_nebula": "星河秘境框",
    "frame_solar": "曜日神冕框",
    "frame_mythic": "太古神纹框",
    "frame_celestial": "九霄天门框",
    "frame_legend": "飞升仙尊框",
}

# 昵称前缀 catalog（key → 展示文案）
PREFIX_CATALOG: dict[str, str] = {
    "prefix_rookie": "叩仙门",
    "prefix_wallflower": "引气入体",
    "prefix_hold_spotter": "炼气期",
    "prefix_climber": "筑基期",
    "prefix_beta_reader": "开光期",
    "prefix_dyno": "辟谷期",
    "prefix_crimp": "心动期",
    "prefix_sloper": "灵寂期",
    "prefix_crusher": "金丹期",
    "prefix_redpoint": "元婴期",
    "prefix_flash": "出窍期",
    "prefix_onsight": "分神期",
    "prefix_setter_friend": "化神期",
    "prefix_veteran": "炼虚期",
    "prefix_summit": "合体期",
    "prefix_crag_rat": "大乘期",
    "prefix_send_machine": "渡劫期",
    "prefix_legend": "真仙境",
    "prefix_goat": "逍遥仙尊",
}

# 旧版里程碑 key → 现 catalog key（装备/解锁归一化用）
LEGACY_COSMETIC_KEY_MAP: dict[str, str] = {
    "frame_bronze": "frame_bronze",
    "frame_silver": "frame_silver",
    "frame_gold": "frame_gold",
    "prefix_climber": "prefix_climber",
    "prefix_crusher": "prefix_crusher",
    "prefix_veteran": "prefix_veteran",
}

# Lv2–Lv20 每级固定 1 相框 + 1 前缀；Lv5/10/15 保留每日额度加成
_LEVEL_COSMETIC_PAIRS: dict[int, tuple[str, str]] = {
    2: ("frame_chalk", "prefix_rookie"),
    3: ("frame_bronze", "prefix_wallflower"),
    4: ("frame_copper", "prefix_hold_spotter"),
    5: ("frame_jade", "prefix_climber"),
    6: ("frame_coral", "prefix_beta_reader"),
    7: ("frame_sapphire", "prefix_dyno"),
    8: ("frame_silver", "prefix_crimp"),
    9: ("frame_amethyst", "prefix_sloper"),
    10: ("frame_ruby", "prefix_crusher"),
    11: ("frame_emerald", "prefix_redpoint"),
    12: ("frame_gold", "prefix_flash"),
    13: ("frame_aurora", "prefix_onsight"),
    14: ("frame_glacier", "prefix_setter_friend"),
    15: ("frame_volcano", "prefix_veteran"),
    16: ("frame_nebula", "prefix_summit"),
    17: ("frame_solar", "prefix_crag_rat"),
    18: ("frame_mythic", "prefix_send_machine"),
    19: ("frame_celestial", "prefix_legend"),
    20: ("frame_legend", "prefix_goat"),
}

LEVEL_GRANTS: dict[int, dict[str, Any]] = {}
for _lv, (_frame, _prefix) in _LEVEL_COSMETIC_PAIRS.items():
    LEVEL_GRANTS[_lv] = {"cosmetics": [_frame, _prefix]}
LEVEL_GRANTS[5]["extra_daily_routes"] = 1
LEVEL_GRANTS[10]["extra_daily_routes"] = 1
LEVEL_GRANTS[15]["extra_daily_gyms"] = 1

# 兼容旧引用
COSMETIC_PREFIX_LABELS = PREFIX_CATALOG


def normalize_cosmetic_key(key: str) -> str:
    return LEGACY_COSMETIC_KEY_MAP.get(key, key)


def level_from_xp(xp: int) -> int:
    xp = max(0, int(xp))
    level = 1
    for lv in range(2, MAX_LEVEL + 1):
        if xp >= THRESHOLD_LEVEL_MIN_XP[lv]:
            level = lv
        else:
            break
    return level


def xp_progress_segment(xp: int) -> tuple[int, int, int | None]:
    """返回 (当前等级, 当前段内已得 XP, 升到下一级所需本段 XP 上限).

    若已满级，第三项为 None，第二项为超出最后一档阈值的溢出 XP（可展示满条）。
    """
    xp = max(0, int(xp))
    lv = level_from_xp(xp)
    low = THRESHOLD_LEVEL_MIN_XP[lv]
    if lv >= MAX_LEVEL:
        return lv, xp - low, None
    high = THRESHOLD_LEVEL_MIN_XP[lv + 1]
    return lv, xp - low, high - low


def cosmetics_unlocked_through_level(level: int) -> list[str]:
    """累计达到 level 时应拥有的全部装扮（Lv2 起每级一对）。"""
    level = max(1, min(int(level), MAX_LEVEL))
    out: list[str] = []
    for lv in range(2, level + 1):
        row = LEVEL_GRANTS.get(lv)
        if not row:
            continue
        for k in row.get("cosmetics") or []:
            nk = normalize_cosmetic_key(k)
            if nk not in out:
                out.append(nk)
    return out


def cosmetics_unlocked_between_levels(old_level: int, new_level: int) -> list[str]:
    if new_level <= old_level:
        return []
    expected = cosmetics_unlocked_through_level(new_level)
    already = set(cosmetics_unlocked_through_level(old_level))
    return [k for k in expected if k not in already]


def extra_daily_routes_for_level(level: int) -> int:
    n = 0
    for lv, row in sorted(LEVEL_GRANTS.items()):
        if lv <= level:
            n += int(row.get("extra_daily_routes") or 0)
    return n


def extra_daily_gyms_for_level(level: int) -> int:
    n = 0
    for lv, row in sorted(LEVEL_GRANTS.items()):
        if lv <= level:
            n += int(row.get("extra_daily_gyms") or 0)
    return n


def all_cosmetic_keys() -> frozenset[str]:
    return frozenset(FRAME_CATALOG) | frozenset(PREFIX_CATALOG)


def utc_calendar_date_str(now: datetime | None = None) -> str:
    """当前 UTC 日历日 YYYY-MM-DD（用于按日 dedupe 键）。"""
    if now is None:
        now = datetime.now(timezone.utc)
    elif now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    return now.astimezone(timezone.utc).strftime("%Y-%m-%d")


def gym_created_daily_dedupe_key(user_id: UUID, day: str | None = None) -> str:
    """同一用户每个 UTC 日最多结算一次「创建岩馆」经验（删馆再建无法重复刷）。"""
    d = day or utc_calendar_date_str()
    return f"gym_created_daily:{user_id}:{d}"


def route_created_daily_dedupe_key(user_id: UUID, day: str | None = None) -> str:
    """同一用户每个 UTC 日最多结算一次「创建线路」经验。"""
    d = day or utc_calendar_date_str()
    return f"route_created_daily:{user_id}:{d}"


def gym_check_in_daily_dedupe_key(
    user_id: UUID, gym_id: UUID, day: str | None = None
) -> str:
    """同一用户同一岩馆每个 UTC 日最多结算一次打卡经验。"""
    d = day or utc_calendar_date_str()
    return f"gym_check_in:{user_id}:{gym_id}:{d}"


def gym_check_in_onsite_bonus_dedupe_key(
    user_id: UUID, gym_id: UUID, day: str | None = None
) -> str:
    """同一用户同一岩馆每个 UTC 日最多结算一次到店额外打卡经验。"""
    d = day or utc_calendar_date_str()
    return f"gym_check_in_onsite:{user_id}:{gym_id}:{d}"
