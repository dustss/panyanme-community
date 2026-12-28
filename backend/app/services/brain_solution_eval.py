"""脑攀解法评分（与前端 brainSolutionEval.ts 对齐的服务端权威实现）。

基于标准体型与二维岩壁估算：可行性 / 稳定性 / 累计强度。
"""
from __future__ import annotations

import math
from typing import Any, Optional

WALL_METERS = 3.5
ARM_METERS = 0.62
LEG_METERS = 0.78
SHOULDER_HALF_METERS = 0.19
HIP_HALF_METERS = 0.12
HEAD_RADIUS_METERS = 0.11
TORSO_MIN_METERS = 0.42
TORSO_MAX_METERS = 0.72
EVAL_ASPECT = 3 / 4
COMFORT_STRETCH = 1.0
HARD_STRETCH = 1.18
FAIL_STRETCH = 1.35

LIMBS = ("LH", "RH", "LF", "RF")
HAND_LIMBS = ("LH", "RH")
FOOT_LIMBS = ("LF", "RF")

Pt = tuple[float, float]
Contact = Optional[dict[str, Any]]
Body = dict[str, Contact]


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, v))


def _round_score(v: float) -> int:
    return int(round(_clamp(v, 0, 100)))


def _dist(a: Pt, b: Pt) -> float:
    return math.hypot(b[0] - a[0], b[1] - a[1])


def _mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0


def _is_hand(limb: str) -> bool:
    return limb in HAND_LIMBS


def _is_turn(step: dict) -> bool:
    return step.get("turn") == "around"


def _is_chord(step: dict) -> bool:
    return isinstance(step.get("simultaneous"), list)


def _step_atoms(step: dict) -> list[dict]:
    if _is_turn(step):
        return []
    if _is_chord(step):
        atoms = list(step["simultaneous"])
        atoms.sort(
            key=lambda m: LIMBS.index(m["limb"]) if m.get("limb") in LIMBS else 99
        )
        return atoms
    return [step]


def _kind_of(move: dict) -> str:
    return move.get("kind") or "hold"


def _move_contact(move: dict) -> dict:
    kind = _kind_of(move)
    if kind == "wall":
        return {"kind": "wall", "x": float(move.get("x") or 0.0), "y": float(move.get("y") or 0.0)}
    if kind == "free":
        return {"kind": "free"}
    return {"kind": "hold", "hold": int(move.get("hold") or 0)}


def _is_support(c: Contact) -> bool:
    return c is not None and c.get("kind") in ("hold", "wall")


def _contact_point(contact: Contact, holds: dict[int, dict]) -> Optional[Pt]:
    if not contact:
        return None
    kind = contact.get("kind")
    if kind == "wall":
        return float(contact["x"]), float(contact["y"])
    if kind == "hold":
        h = holds.get(int(contact["hold"]))
        return (float(h["cx"]), float(h["cy"])) if h else None
    return None


def _to_iso(cx: float, cy: float, aspect: float) -> Pt:
    return cx * aspect, cy


def units_per_meter(holds: list[dict]) -> float:
    if not holds:
        return 0.7 / WALL_METERS
    ys = [float(h["cy"]) for h in holds]
    span = max(ys) - min(ys)
    return (span if span > 0.15 else 0.7) / WALL_METERS


def _reach_radius(limb: str, upm: float) -> float:
    return (ARM_METERS if _is_hand(limb) else LEG_METERS) * upm


def _ground_line(holds: list[dict]) -> float:
    lowest = max((float(h["cy"]) for h in holds), default=0.9)
    return min(lowest + 0.06, 0.97)


def _mean_pt(pts: list[Pt]) -> Optional[Pt]:
    if not pts:
        return None
    return sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)


def _limb_point(body: Body, limb: str, holds: dict[int, dict], aspect: float) -> Optional[Pt]:
    p = _contact_point(body.get(limb), holds)
    return _to_iso(p[0], p[1], aspect) if p else None


def _dangle_end(
    frm: Pt,
    direction: Pt,
    perp: Pt,
    limb: str,
    upm: float,
    ground: float,
    facing_away: bool,
) -> Pt:
    anatomical_left = limb in ("LH", "LF")
    side = 1 if anatomical_left == facing_away else -1
    out = 0.38 if _is_hand(limb) else 0.22
    length = (ARM_METERS if _is_hand(limb) else LEG_METERS) * upm * 0.92
    dx = direction[0] + perp[0] * out * side
    dy = direction[1] + perp[1] * out * side
    n = math.hypot(dx, dy) or 1.0
    return frm[0] + (dx / n) * length, min(frm[1] + (dy / n) * length, ground)


def _anchor(figure: dict, limb: str) -> Pt:
    swap = figure["facing_away"]
    if limb == "LH":
        return figure["shoulder_r"] if swap else figure["shoulder_l"]
    if limb == "RH":
        return figure["shoulder_l"] if swap else figure["shoulder_r"]
    if limb == "LF":
        return figure["hip_r"] if swap else figure["hip_l"]
    return figure["hip_l"] if swap else figure["hip_r"]


def build_figure(
    body: Body,
    holds: dict[int, dict],
    aspect: float,
    upm: float,
    facing_away: bool = False,
) -> dict:
    """精简版假人几何：只要肩/髋/末端，用于伸展与重心估算。"""
    all_holds = list(holds.values())
    hand_pts = [p for l in HAND_LIMBS if (p := _limb_point(body, l, holds, aspect))]
    foot_pts = [p for l in FOOT_LIMBS if (p := _limb_point(body, l, holds, aspect))]
    ground = _ground_line(all_holds)
    body_span = (ARM_METERS + TORSO_MIN_METERS + LEG_METERS) * upm

    hand_mid = _mean_pt(hand_pts)
    foot_mid = _mean_pt(foot_pts)
    if hand_mid is None and foot_mid is None:
        xs = sorted(float(h["cx"]) for h in all_holds) if all_holds else [0.5]
        mid_x = xs[len(xs) // 2]
        foot_mid = (mid_x * aspect, ground)
        hand_mid = (foot_mid[0], foot_mid[1] - body_span)
    if hand_mid is not None and foot_mid is None:
        foot_mid = (hand_mid[0], min(hand_mid[1] + body_span, ground))
    if foot_mid is not None and hand_mid is None:
        hand_mid = (foot_mid[0], foot_mid[1] - body_span)
    assert hand_mid is not None and foot_mid is not None

    gap = _dist(hand_mid, foot_mid)
    direction = (
        ((foot_mid[0] - hand_mid[0]) / gap, (foot_mid[1] - hand_mid[1]) / gap)
        if gap > 1e-6
        else (0.0, 1.0)
    )
    torso_len = _clamp(gap * 0.42, TORSO_MIN_METERS * upm, TORSO_MAX_METERS * upm)
    center = (
        hand_mid[0] + (foot_mid[0] - hand_mid[0]) * 0.5,
        hand_mid[1] + (foot_mid[1] - hand_mid[1]) * 0.5,
    )
    shoulder = (
        center[0] - direction[0] * torso_len * 0.5,
        center[1] - direction[1] * torso_len * 0.5,
    )
    hip = (
        center[0] + direction[0] * torso_len * 0.5,
        center[1] + direction[1] * torso_len * 0.5,
    )
    perp = (direction[1], -direction[0])
    sh = SHOULDER_HALF_METERS * upm
    hh = HIP_HALF_METERS * upm

    figure: dict[str, Any] = {
        "facing_away": facing_away,
        "shoulder_l": (shoulder[0] - perp[0] * sh, shoulder[1] - perp[1] * sh),
        "shoulder_r": (shoulder[0] + perp[0] * sh, shoulder[1] + perp[1] * sh),
        "hip_l": (hip[0] - perp[0] * hh, hip[1] - perp[1] * hh),
        "hip_r": (hip[0] + perp[0] * hh, hip[1] + perp[1] * hh),
        "limbs": {},
    }
    for limb in (*HAND_LIMBS, *FOOT_LIMBS):
        frm = _anchor(figure, limb)
        placed = _limb_point(body, limb, holds, aspect)
        to = placed or _dangle_end(frm, direction, perp, limb, upm, ground, facing_away)
        figure["limbs"][limb] = {"from": frm, "to": to, "placed": placed is not None}
    return figure


def _stretch_of(figure: dict, limb: str, upm: float) -> Optional[float]:
    part = figure["limbs"].get(limb)
    if not part or not part["placed"]:
        return None
    return _dist(_anchor(figure, limb), part["to"]) / _reach_radius(limb, upm)


def _stretch_to_feasibility(stretch: float) -> float:
    if stretch <= COMFORT_STRETCH:
        return 100.0
    if stretch <= HARD_STRETCH:
        return 100.0 - ((stretch - COMFORT_STRETCH) / (HARD_STRETCH - COMFORT_STRETCH)) * 28
    if stretch <= FAIL_STRETCH:
        return 72.0 - ((stretch - HARD_STRETCH) / (FAIL_STRETCH - HARD_STRETCH)) * 42
    return max(8.0, 30.0 - (stretch - FAIL_STRETCH) * 28)


def _support_limbs(body: Body) -> list[str]:
    return [l for l in LIMBS if _is_support(body.get(l))]


def _posture_stability(
    body: Body, holds: dict[int, dict], aspect: float, figure: dict
) -> float:
    supports = _support_limbs(body)
    if not supports:
        return 15.0
    feet = [l for l in supports if not _is_hand(l)]
    hands = [l for l in supports if _is_hand(l)]
    if not feet:
        base = 38.0 if len(hands) >= 2 else 22.0
    elif len(feet) == 1:
        base = 62.0 if hands else 40.0
    else:
        base = 88.0 if hands else 70.0
    if len(supports) == 1:
        base = min(base, 28.0)
    elif len(supports) >= 3:
        base += 6.0

    base_limbs = feet or supports
    pts = []
    for limb in base_limbs:
        p = _contact_point(body.get(limb), holds)
        if p:
            pts.append(_to_iso(p[0], p[1], aspect))
    if not pts:
        return _clamp(base, 0, 100)

    min_x = min(p[0] for p in pts)
    max_x = max(p[0] for p in pts)
    mid_x = (min_x + max_x) / 2
    half_w = max((max_x - min_x) / 2, 0.018)
    shoulder_mid = (
        (figure["shoulder_l"][0] + figure["shoulder_r"][0]) / 2,
        (figure["shoulder_l"][1] + figure["shoulder_r"][1]) / 2,
    )
    hip_mid = (
        (figure["hip_l"][0] + figure["hip_r"][0]) / 2,
        (figure["hip_l"][1] + figure["hip_r"][1]) / 2,
    )
    com_x = shoulder_mid[0] * 0.45 + hip_mid[0] * 0.55
    lateral = abs(com_x - mid_x) / half_w
    if lateral > 0.85:
        base -= min(40.0, (lateral - 0.85) * 28)
    if lateral > 1.6:
        base -= 12.0
    return _clamp(base, 0, 100)


def _atom_move_cost(
    prev: Body,
    limb: str,
    contact: dict,
    holds: dict[int, dict],
    aspect: float,
    upm: float,
    facing_away: bool,
) -> float:
    next_body = {**prev, limb: contact}
    after = build_figure(next_body, holds, aspect, upm, facing_away)
    feet_before = sum(1 for l in FOOT_LIMBS if _is_support(prev.get(l)))
    support_mult = 1.35 if feet_before == 0 else 1.12 if feet_before == 1 else 1.0

    if contact.get("kind") == "free":
        return (0.1 if _is_hand(limb) else 0.06) * support_mult

    stretch = _stretch_of(after, limb, upm) or 1.0
    stretch_mult = 1 + max(0.0, stretch - 0.95) * 0.9
    limb_mult = 1.2 if _is_hand(limb) else 0.75
    if not _is_support(prev.get(limb)):
        return 0.22 * limb_mult * stretch_mult * support_mult

    before = build_figure(prev, holds, aspect, upm, facing_away)
    frm = before["limbs"].get(limb)
    to = after["limbs"].get(limb)
    if not frm or not to:
        return 0.15 * limb_mult
    meters = _dist(frm["to"], to["to"]) / max(upm, 1e-6)
    return min(meters, 1.8) * limb_mult * stretch_mult * support_mult


def evaluate_brain_solution(
    steps: list[dict],
    holds: list[dict],
    aspect: float = EVAL_ASPECT,
) -> Optional[dict[str, int]]:
    """返回 {feasibility, stability, intensity}；无法评估时 None。"""
    if not steps or len(holds) < 2:
        return None
    hold_map = {int(h["ordinal"]): h for h in holds}
    upm = units_per_meter(holds)
    body: Body = {l: None for l in LIMBS}
    facing_away = False
    feas_steps: list[float] = []
    stab_steps: list[float] = []
    intensity_cost = 0.0

    for step in steps:
        if _is_turn(step):
            facing_away = not facing_away
            continue
        atoms = _step_atoms(step)
        step_cost = 0.0
        for m in atoms:
            step_cost += _atom_move_cost(
                body, m["limb"], _move_contact(m), hold_map, aspect, upm, facing_away
            )
        if len(atoms) >= 2:
            step_cost *= 1 + 0.08 * (len(atoms) - 1)
        intensity_cost += step_cost

        for m in atoms:
            body[m["limb"]] = _move_contact(m)
        figure = build_figure(body, hold_map, aspect, upm, facing_away)
        supports = _support_limbs(body)
        if len(supports) < 2:
            continue

        limb_scores = []
        for limb in (*HAND_LIMBS, *FOOT_LIMBS):
            s = _stretch_of(figure, limb, upm)
            if s is not None:
                limb_scores.append(_stretch_to_feasibility(s))
        feas = (
            100.0
            if not limb_scores
            else 0.65 * min(limb_scores) + 0.35 * _mean(limb_scores)
        )
        if len(atoms) >= 3:
            feas -= 8
        if len(atoms) >= 4:
            feas -= 6
        feas_steps.append(_clamp(feas, 0, 100))
        stab_steps.append(_posture_stability(body, hold_map, aspect, figure))

    if not feas_steps and not stab_steps:
        return {
            "feasibility": 70,
            "stability": 70,
            "intensity": _round_score(100 * (1 - math.exp(-intensity_cost / 3.8))),
        }

    feasibility = _round_score(
        70 if not feas_steps else 0.55 * min(feas_steps) + 0.45 * _mean(feas_steps)
    )
    stability = _round_score(
        70 if not stab_steps else 0.5 * min(stab_steps) + 0.5 * _mean(stab_steps)
    )
    intensity = _round_score(100 * (1 - math.exp(-intensity_cost / 5.2)))
    return {
        "feasibility": feasibility,
        "stability": stability,
        "intensity": intensity,
    }


def scores_from_holds_and_moves(
    holds: list[Any], moves: list[dict]
) -> Optional[dict[str, int]]:
    """接受 ORM RouteHold 或 dict。"""
    hold_dicts = []
    for h in holds:
        if isinstance(h, dict):
            hold_dicts.append(h)
        else:
            hold_dicts.append(
                {
                    "ordinal": h.ordinal,
                    "cx": float(h.cx),
                    "cy": float(h.cy),
                }
            )
    return evaluate_brain_solution(moves or [], hold_dicts)
