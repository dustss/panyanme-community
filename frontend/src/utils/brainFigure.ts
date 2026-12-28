/**
 * 假人骨架的几何推算：由「四肢各踩在哪个岩点」反推出躯干、肩髋与四肢曲线。
 *
 * 坐标空间：岩点的 cx / cy 是各轴独立归一化的（x、y 都是 0–1），横竖比例并不一致，
 * 直接在这个空间里算距离会被图片宽高比扭曲——圆画成椭圆、垂线也不垂直。
 * 所以这里一进来就换算到「以图片高度为 1 的等比空间」：x 乘以宽高比，y 不变。
 * 对外暴露的点都在等比空间里，渲染时配 viewBox="0 0 {aspect} 1" 即可对齐。
 */
import type { Limb, PuzzleHold } from "../types";
import {
  FOOT_LIMBS,
  HAND_LIMBS,
  contactPoint,
  isHand,
  type BodyState,
  type Contact,
} from "./brainClimbing";

export type Pt = { x: number; y: number };

/**
 * 岩馆抱石墙的典型高度。用它把画面尺度折算成米——线路的竖直跨度在实测的
 * 143 条题目里稳定落在 0.63–0.88，而墙高各馆都差不多，所以这是目前最靠谱的
 * 比例锚点（用岩点中位尺寸反推过，离散度高达三倍，不可用）。
 */
const WALL_METERS = 3.5;

/** 肩到手的舒适可达距离；超出只做视觉提示，不拦截落点 */
export const ARM_METERS = 0.62;
/** 髋到脚的舒适可达距离 */
export const LEG_METERS = 0.78;

/** 上臂 / 前臂、大腿 / 小腿。各自求和等于上面的可达半径，可达判定不受影响 */
const UPPER_ARM_METERS = 0.32;
const FOREARM_METERS = ARM_METERS - UPPER_ARM_METERS;
const THIGH_METERS = 0.42;
const SHIN_METERS = LEG_METERS - THIGH_METERS;

const SHOULDER_HALF_METERS = 0.19;
const HIP_HALF_METERS = 0.12;
const HEAD_RADIUS_METERS = 0.11;
const TORSO_MIN_METERS = 0.42;
const TORSO_MAX_METERS = 0.72;

export type FigureLimb = {
  limb: Limb;
  /** 根部：手在肩、脚在髋 */
  from: Pt;
  /** 肘 / 膝。由两段式 IK 解出，不是凑出来的弧线控制点 */
  joint: Pt;
  /** 末端：已接触时是接触点，否则是自然垂下的位置 */
  to: Pt;
  /** 上下两段的长度，渲染时据此做锥形描边 */
  upper: number;
  lower: number;
  placed: boolean;
  contact: Contact | null;
};

export type Figure = {
  /** false = 面朝墙（背面视角）；true = 背对墙（正面视角，左右肢体镜像） */
  facingAway: boolean;
  head: Pt;
  headRadius: number;
  /** 头顶朝向（由躯干方向取反），头像要顺着身体转 */
  headDir: Pt;
  neck: Pt;
  shoulderL: Pt;
  shoulderR: Pt;
  hipL: Pt;
  hipR: Pt;
  /** 四肢齐全：没上墙的也画出来垂着，这样它们同样可以被拖上墙 */
  limbs: FigureLimb[];
};

function lerp(a: Pt, b: Pt, t: number): Pt {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function dist(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** 画面上 1 米对应多少「图片高度」单位 */
export function unitsPerMeter(holds: PuzzleHold[]): number {
  if (holds.length === 0) return 0.7 / WALL_METERS;
  const ys = holds.map((h) => h.cy);
  const span = Math.max(...ys) - Math.min(...ys);
  // 跨度过小多半是岩点没识别全，退回一个典型值，免得假人缩成一团
  return (span > 0.15 ? span : 0.7) / WALL_METERS;
}

/** 归一化坐标 → 等比空间 */
export function toIso(cx: number, cy: number, aspect: number): Pt {
  return { x: cx * aspect, y: cy };
}

/** 等比空间 → 归一化坐标 */
export function fromIso(p: Pt, aspect: number): { x: number; y: number } {
  return { x: p.x / aspect, y: p.y };
}

function limbPoint(
  body: BodyState,
  limb: Limb,
  map: Map<number, PuzzleHold>,
  aspect: number,
): Pt | null {
  const p = contactPoint(body[limb], map);
  return p ? toIso(p.x, p.y, aspect) : null;
}

function meanPoint(pts: Pt[]): Pt | null {
  if (pts.length === 0) return null;
  const sx = pts.reduce((s, p) => s + p.x, 0);
  const sy = pts.reduce((s, p) => s + p.y, 0);
  return { x: sx / pts.length, y: sy / pts.length };
}

/**
 * 站在墙下的预备姿势：一个岩点都还没抓时，人得先有个地方待着，
 * 否则拖动玩法没有起手对象。落在岩点群的水平中位、最低岩点略下方。
 */
/** 地面高度：最低岩点略下方。人再怎么伸也不该戳到画面外去 */
function groundLine(holds: PuzzleHold[]): number {
  const lowest = holds.length ? Math.max(...holds.map((h) => h.cy)) : 0.9;
  return Math.min(lowest + 0.06, 0.97);
}

function groundStance(holds: PuzzleHold[], aspect: number, upm: number): { hand: Pt; foot: Pt } {
  const xs = holds.map((h) => h.cx).sort((a, b) => a - b);
  const midX = xs.length ? xs[Math.floor(xs.length / 2)] : 0.5;
  const foot = { x: midX * aspect, y: groundLine(holds) };
  return {
    hand: { x: foot.x, y: foot.y - (ARM_METERS + TORSO_MIN_METERS + LEG_METERS) * upm },
    foot,
  };
}

/**
 * 由身体状态推出骨架。四肢一只都没上墙时给出站在墙下的预备姿势。
 *
 * 躯干不是固定长度：手脚拉得越开，躯干越长（在合理区间内），这样
 * 「大字挂」和「缩成一团」在画面上能看出区别。
 */
export function buildFigure(
  body: BodyState,
  map: Map<number, PuzzleHold>,
  aspect: number,
  upm: number,
  facingAway = false,
): Figure {
  const handPts = HAND_LIMBS.map((l) => limbPoint(body, l, map, aspect)).filter(
    (p): p is Pt => p != null,
  );
  const footPts = FOOT_LIMBS.map((l) => limbPoint(body, l, map, aspect)).filter(
    (p): p is Pt => p != null,
  );

  const allHolds = Array.from(map.values());
  const ground = groundLine(allHolds);
  const bodySpan = (ARM_METERS + TORSO_MIN_METERS + LEG_METERS) * upm;
  let handMid = meanPoint(handPts);
  let footMid = meanPoint(footPts);
  if (!handMid && !footMid) {
    const g = groundStance(allHolds, aspect, upm);
    handMid = g.hand;
    footMid = g.foot;
  }
  // 只有手（或只有脚）时，沿竖直方向虚拟出另一端，保证躯干有朝向。
  // 下端压在地面上：起步点往往是全线最低的岩点，手抓那么低还直立的话，
  // 整个下半身会掉出画面——真实起步本来也是蹲着的。
  if (handMid && !footMid) {
    footMid = { x: handMid.x, y: Math.min(handMid.y + bodySpan, ground) };
  }
  if (footMid && !handMid) handMid = { x: footMid.x, y: footMid.y - bodySpan };
  if (!handMid || !footMid) throw new Error("unreachable: 躯干两端必有值");

  const gap = dist(handMid, footMid);
  const dir =
    gap > 1e-6
      ? { x: (footMid.x - handMid.x) / gap, y: (footMid.y - handMid.y) / gap }
      : { x: 0, y: 1 };
  const torsoLen = clamp(gap * 0.42, TORSO_MIN_METERS * upm, TORSO_MAX_METERS * upm);

  const center = lerp(handMid, footMid, 0.5);
  const shoulder = { x: center.x - dir.x * torsoLen * 0.5, y: center.y - dir.y * torsoLen * 0.5 };
  const hip = { x: center.x + dir.x * torsoLen * 0.5, y: center.y + dir.y * torsoLen * 0.5 };

  // 垂直于躯干、指向画面右侧的方向，用来撑开肩宽与髋宽。
  // dir 大致朝下 (0,1) 时这里得到 (1,0)，与 LH/RH 按 cx 大小分左右的约定一致。
  const perp = { x: dir.y, y: -dir.x };
  const sh = SHOULDER_HALF_METERS * upm;
  const hh = HIP_HALF_METERS * upm;

  const headR = HEAD_RADIUS_METERS * upm;
  const figure: Figure = {
    facingAway,
    head: { x: shoulder.x - dir.x * headR * 1.55, y: shoulder.y - dir.y * headR * 1.55 },
    headRadius: headR,
    headDir: { x: -dir.x, y: -dir.y },
    neck: { x: shoulder.x - dir.x * headR * 0.5, y: shoulder.y - dir.y * headR * 0.5 },
    shoulderL: { x: shoulder.x - perp.x * sh, y: shoulder.y - perp.y * sh },
    shoulderR: { x: shoulder.x + perp.x * sh, y: shoulder.y + perp.y * sh },
    hipL: { x: hip.x - perp.x * hh, y: hip.y - perp.y * hh },
    hipR: { x: hip.x + perp.x * hh, y: hip.y + perp.y * hh },
    limbs: [],
  };

  for (const limb of [...HAND_LIMBS, ...FOOT_LIMBS]) {
    const from = anchorOf(figure, limb);
    const placedAt = limbPoint(body, limb, map, aspect);
    const to = placedAt ?? dangleEnd(from, dir, perp, limb, upm, ground, facingAway);
    const upper = (isHand(limb) ? UPPER_ARM_METERS : THIGH_METERS) * upm;
    const lower = (isHand(limb) ? FOREARM_METERS : SHIN_METERS) * upm;
    figure.limbs.push({
      limb,
      from,
      joint: solveJoint(from, to, upper, lower, limb, perp, facingAway),
      to,
      upper,
      lower,
      placed: placedAt != null,
      contact: body[limb],
    });
  }

  return figure;
}

/**
 * 两段式 IK：给定根部与末端，解出中间关节（肘 / 膝）的位置。
 *
 * 两段长度固定，关节必然落在「以 from 为心半径 upper」与「以 to 为心半径 lower」
 * 两圆的交点上，取其中一个即可。够不着时（d ≥ upper+lower）两圆相切，
 * h 自然归零、肢体拉直——不需要额外分支。
 */
function solveJoint(
  from: Pt,
  to: Pt,
  upper: number,
  lower: number,
  limb: Limb,
  perp: Pt,
  facingAway: boolean,
): Pt {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.max(1e-5, Math.hypot(dx, dy));
  const ux = dx / d;
  const uy = dy / d;

  // 两端距离夹在 [|upper-lower|, upper+lower]：短于下界两圆内含、长于上界相离，
  // 都会解不出交点。夹住之后关节位置连续变化，肢体折到极限就停住。
  const reach = clamp(d, Math.abs(upper - lower) + 1e-5, upper + lower);
  // 圆交点：从 from 沿 u 走 a，再沿法线偏 h
  const a = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const h = Math.sqrt(Math.max(0, upper * upper - a * a));
  const base = { x: from.x + ux * a, y: from.y + uy * a };

  // 两个解里取肘/膝朝身体外侧撇的那个：左肢往左、右肢往右，看起来才像人。
  // towardOutside 先把法线掰到画面右侧，再按左右肢取反。
  const nx = -uy;
  const ny = ux;
  const towardOutside = nx * perp.x + ny * perp.y >= 0 ? 1 : -1;
  const anatomicalLeft = limb === "LH" || limb === "LF";
  const outward = anatomicalLeft === facingAway ? 1 : -1;
  const sign = outward * towardOutside;

  return { x: base.x + nx * h * sign, y: base.y + ny * h * sign };
}

/**
 * 没上墙的肢体垂在身侧。画出来是为了让它也能被拖上墙——
 * 否则开局四肢皆空，玩家没有可以拖的东西。
 */
function dangleEnd(
  from: Pt,
  dir: Pt,
  perp: Pt,
  limb: Limb,
  upm: number,
  ground: number,
  facingAway: boolean,
): Pt {
  const anatomicalLeft = limb === "LH" || limb === "LF";
  const side = anatomicalLeft === facingAway ? 1 : -1;
  const out = isHand(limb) ? 0.38 : 0.22;
  const len = (isHand(limb) ? ARM_METERS : LEG_METERS) * upm * 0.92;
  const dx = dir.x + perp.x * out * side;
  const dy = dir.y + perp.y * out * side;
  const n = Math.hypot(dx, dy) || 1;
  // 踩到地就不再往下伸；配合肘膝的外撇弧线，看起来就是腿折起来了
  return {
    x: from.x + (dx / n) * len,
    y: Math.min(from.y + (dy / n) * len, ground),
  };
}

/** 某条肢体的根部：手挂在肩上、脚长在髋上 */
export function anchorOf(figure: Figure, limb: Limb): Pt {
  const swap = figure.facingAway;
  switch (limb) {
    case "LH":
      return swap ? figure.shoulderR : figure.shoulderL;
    case "RH":
      return swap ? figure.shoulderL : figure.shoulderR;
    case "LF":
      return swap ? figure.hipR : figure.hipL;
    default:
      return swap ? figure.hipL : figure.hipR;
  }
}

/**
 * 两个骨架之间做线性插值。骨架就是一袋点，逐点插就能得到平滑的过渡——
 * SVG 的 path d 没法用 CSS 过渡，只能自己补间。
 * 两个骨架的 limbs 都按 [...HAND_LIMBS, ...FOOT_LIMBS] 顺序生成，可以按下标对齐。
 */
export function lerpFigure(a: Figure, b: Figure, t: number): Figure {
  const p = (u: Pt, v: Pt): Pt => ({ x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t });
  const n = (u: number, v: number) => u + (v - u) * t;
  return {
    facingAway: b.facingAway,
    head: p(a.head, b.head),
    headRadius: n(a.headRadius, b.headRadius),
    headDir: p(a.headDir, b.headDir),
    neck: p(a.neck, b.neck),
    shoulderL: p(a.shoulderL, b.shoulderL),
    shoulderR: p(a.shoulderR, b.shoulderR),
    hipL: p(a.hipL, b.hipL),
    hipR: p(a.hipR, b.hipR),
    limbs: b.limbs.map((lb, i) => {
      const la = a.limbs[i]?.limb === lb.limb ? a.limbs[i] : lb;
      return {
        limb: lb.limb,
        from: p(la.from, lb.from),
        joint: p(la.joint, lb.joint),
        to: p(la.to, lb.to),
        upper: n(la.upper, lb.upper),
        lower: n(la.lower, lb.lower),
        // 落点状态不插值：过半程后就按目标算，否则刚离开墙的肢体整段补间都还亮着
        placed: t >= 0.5 ? lb.placed : la.placed,
        contact: t >= 0.5 ? lb.contact : la.contact,
      };
    }),
  };
}

/** 先快后慢，收尾稳一点，像真的把手搭上去 */
export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/** 这条肢体舒适可达的半径（等比空间单位） */
export function reachRadius(limb: Limb, upm: number): number {
  return (isHand(limb) ? ARM_METERS : LEG_METERS) * upm;
}

/**
 * 拖动时的伸展程度：1 以内是够得舒服，越大越勉强。
 * 只用于视觉提示——按产品决定，超出可达也不拦落点。
 */
export function stretchRatio(from: Pt, to: Pt, limb: Limb, upm: number): number {
  return dist(from, to) / reachRadius(limb, upm);
}
