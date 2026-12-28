/**
 * 脑攀解法评分（首版）：基于标准体型与二维岩壁的估算。
 *
 * 不做「对错」判定，只回答三件事：
 * 1. 可行性：四肢是否够得着、是否接近极限伸展
 * 2. 稳定性：支撑点数量与重心相对支撑区是否偏航
 * 3. 累计强度：移动距离 × 伸展 × 缺脚支撑 的累计负荷
 *
 * 缺少身高/臂展/墙倾角/岩点抓握方向，故分数仅作相对参考。
 */
import type { BrainStep, Limb, PuzzleHold } from "../types";
import { isBrainTurn } from "../types";
import {
  EMPTY_BODY,
  FOOT_LIMBS,
  HAND_LIMBS,
  LIMB_LABELS,
  applyStep,
  contactPoint,
  isHand,
  moveContact,
  stepMoves,
  type BodyState,
  type Contact,
} from "./brainClimbing";
import {
  anchorOf,
  buildFigure,
  reachRadius,
  toIso,
  unitsPerMeter,
  type Pt,
} from "./brainFigure";

/** 与岩壁组件一致：竖构图默认 3:4，在无实测宽高比时用作等比换算 */
const EVAL_ASPECT = 3 / 4;

/** 舒适可达内视为完全可行；超过此倍数开始扣分 */
const COMFORT_STRETCH = 1.0;
/** 超过此倍数视为勉强 / 疑似够不着（假人 IK 在极限附近会有噪声） */
const HARD_STRETCH = 1.18;
const FAIL_STRETCH = 1.35;

export type BrainSolutionEval = {
  /** 0–100，越高越容易完成 */
  feasibility: number;
  /** 0–100，越高越容易稳住 */
  stability: number;
  /** 0–100，越高越耗体力 */
  intensity: number;
  /** 1–3 条关键解释（含拍号） */
  notes: string[];
  disclaimer: string;
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function roundScore(v: number): number {
  return Math.round(clamp(v, 0, 100));
}

function dist(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function mean(xs: number[]): number {
  if (xs.length === 0) return 0;
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

function isSupport(c: Contact | null): c is Contact {
  return c != null && (c.kind === "hold" || c.kind === "wall");
}

function supportLimbs(body: BodyState): Limb[] {
  return (["LH", "RH", "LF", "RF"] as Limb[]).filter((l) => isSupport(body[l]));
}

function stretchOfLimb(
  figure: ReturnType<typeof buildFigure>,
  limb: Limb,
  upm: number,
): number | null {
  const part = figure.limbs.find((l) => l.limb === limb);
  if (!part?.placed) return null;
  const from = anchorOf(figure, limb);
  return dist(from, part.to) / reachRadius(limb, upm);
}

/** 单肢伸展 → 可行性分（100 最好） */
function stretchToFeasibility(stretch: number): number {
  if (stretch <= COMFORT_STRETCH) return 100;
  if (stretch <= HARD_STRETCH) {
    return 100 - ((stretch - COMFORT_STRETCH) / (HARD_STRETCH - COMFORT_STRETCH)) * 28;
  }
  if (stretch <= FAIL_STRETCH) {
    return 72 - ((stretch - HARD_STRETCH) / (FAIL_STRETCH - HARD_STRETCH)) * 42;
  }
  return Math.max(8, 30 - (stretch - FAIL_STRETCH) * 28);
}

/**
 * 由接触点估算重心与支撑底：脚优先；无脚时用手点。
 * 横向偏航相对支撑半宽越大，越不稳。
 */
function postureStability(
  body: BodyState,
  map: Map<number, PuzzleHold>,
  aspect: number,
  figure: ReturnType<typeof buildFigure>,
): number {
  const supports = supportLimbs(body);
  if (supports.length === 0) return 15;

  const feet = supports.filter((l) => !isHand(l));
  const hands = supports.filter((l) => isHand(l));

  let base = 40;
  if (feet.length === 0) {
    // 纯吊：能挂住，但容错很低
    base = hands.length >= 2 ? 38 : 22;
  } else if (feet.length === 1) {
    base = hands.length >= 1 ? 62 : 40;
  } else {
    base = hands.length >= 1 ? 88 : 70;
  }

  // 三点以上加成，单点重罚
  if (supports.length === 1) base = Math.min(base, 28);
  else if (supports.length >= 3) base += 6;

  const baseLimbs = feet.length > 0 ? feet : supports;
  const pts = baseLimbs
    .map((l) => contactPoint(body[l], map))
    .filter((p): p is { x: number; y: number } => p != null)
    .map((p) => toIso(p.x, p.y, aspect));
  if (pts.length === 0) return clamp(base, 0, 100);

  const minX = Math.min(...pts.map((p) => p.x));
  const maxX = Math.max(...pts.map((p) => p.x));
  const midX = (minX + maxX) / 2;
  const halfW = Math.max((maxX - minX) / 2, 0.018);

  const shoulderMid = {
    x: (figure.shoulderL.x + figure.shoulderR.x) / 2,
    y: (figure.shoulderL.y + figure.shoulderR.y) / 2,
  };
  const hipMid = {
    x: (figure.hipL.x + figure.hipR.x) / 2,
    y: (figure.hipL.y + figure.hipR.y) / 2,
  };
  const com = {
    x: shoulderMid.x * 0.45 + hipMid.x * 0.55,
    y: shoulderMid.y * 0.45 + hipMid.y * 0.55,
  };

  const lateral = Math.abs(com.x - midX) / halfW;
  if (lateral > 0.85) base -= Math.min(40, (lateral - 0.85) * 28);
  if (lateral > 1.6) base -= 12;

  return clamp(base, 0, 100);
}

function atomMoveCost(
  prev: BodyState,
  limb: Limb,
  contact: Contact,
  map: Map<number, PuzzleHold>,
  aspect: number,
  upm: number,
  facingAway: boolean,
): number {
  const nextBody = { ...prev, [limb]: contact };
  const afterFig = buildFigure(nextBody, map, aspect, upm, facingAway);

  const feetBefore = FOOT_LIMBS.filter((l) => isSupport(prev[l])).length;
  let supportMult = 1;
  if (feetBefore === 0) supportMult = 1.35;
  else if (feetBefore === 1) supportMult = 1.12;

  if (contact.kind === "free") {
    return (isHand(limb) ? 0.1 : 0.06) * supportMult;
  }

  const stretch = stretchOfLimb(afterFig, limb, upm) ?? 1;
  const stretchMult = 1 + Math.max(0, stretch - 0.95) * 0.9;
  const limbMult = isHand(limb) ? 1.2 : 0.75;

  // 首次上墙：假人垂臂/垂腿到落点的几何距离会被躯干摆位放大，不能当真。
  // 只记一笔「建立接触」的小成本，真正累计强度看之后的换点。
  if (!isSupport(prev[limb])) {
    return 0.22 * limbMult * stretchMult * supportMult;
  }

  const beforeFig = buildFigure(prev, map, aspect, upm, facingAway);
  const fromPart = beforeFig.limbs.find((l) => l.limb === limb);
  const toPart = afterFig.limbs.find((l) => l.limb === limb);
  if (!fromPart || !toPart) return 0.15 * limbMult;
  const meters = dist(fromPart.to, toPart.to) / Math.max(upm, 1e-6);
  return Math.min(meters, 1.8) * limbMult * stretchMult * supportMult;
}

/**
 * 评估一套脑攀动作。holds 不足时返回 null。
 */
export function evaluateBrainSolution(
  steps: BrainStep[],
  holds: PuzzleHold[],
  aspect = EVAL_ASPECT,
): BrainSolutionEval | null {
  if (steps.length === 0 || holds.length < 2) return null;

  const map = new Map(holds.map((h) => [h.ordinal, h]));
  const upm = unitsPerMeter(holds);
  let body = { ...EMPTY_BODY };
  let facingAway = false;

  const feasSteps: { index: number; score: number; stretch: number; limb: Limb | null }[] = [];
  const stabSteps: { index: number; score: number }[] = [];
  let intensityCost = 0;
  let maxAtomCost = 0;
  let maxAtomStep = 0;

  steps.forEach((step, i) => {
    const stepIndex = i + 1;
    if (isBrainTurn(step)) {
      facingAway = !facingAway;
      // 转身本身几乎不改变接触几何，不单独打可行性/稳定性分
      return;
    }

    const atoms = stepMoves(step);
    // 先按原子累计强度（同时动作略加税）
    let stepCost = 0;
    for (const m of atoms) {
      const c = moveContact(m);
      const cost = atomMoveCost(body, m.limb, c, map, aspect, upm, facingAway);
      stepCost += cost;
      if (cost > maxAtomCost) {
        maxAtomCost = cost;
        maxAtomStep = stepIndex;
      }
    }
    if (atoms.length >= 2) stepCost *= 1 + 0.08 * (atoms.length - 1);
    intensityCost += stepCost;

    body = applyStep(body, step);
    const figure = buildFigure(body, map, aspect, upm, facingAway);
    const supports = supportLimbs(body);

    // 起步建立姿势（少于 2 个有效支撑）时，假人躯干约束不足，伸展读数噪声大，跳过可行性。
    if (supports.length >= 2) {
      const limbScores: number[] = [];
      let worstStretch = 0;
      let worstLimb: Limb | null = null;
      for (const limb of [...HAND_LIMBS, ...FOOT_LIMBS]) {
        const s = stretchOfLimb(figure, limb, upm);
        if (s == null) continue;
        limbScores.push(stretchToFeasibility(s));
        if (s > worstStretch) {
          worstStretch = s;
          worstLimb = limb;
        }
      }
      // 最差肢主导，但不完全抹掉其余肢的舒适度
      let feas =
        limbScores.length === 0
          ? 100
          : 0.65 * Math.min(...limbScores) + 0.35 * mean(limbScores);
      if (atoms.length >= 3) feas -= 8;
      if (atoms.length >= 4) feas -= 6;
      feasSteps.push({
        index: stepIndex,
        score: clamp(feas, 0, 100),
        stretch: worstStretch,
        limb: worstLimb,
      });
    }

    // 稳定性同样跳过「只放了一只手脚」的起步拍，避免永远被第 1 拍拖垮
    if (supports.length >= 2) {
      stabSteps.push({
        index: stepIndex,
        score: postureStability(body, map, aspect, figure),
      });
    }
  });

  if (feasSteps.length === 0 && stabSteps.length === 0) {
    return {
      feasibility: 70,
      stability: 70,
      intensity: roundScore(100 * (1 - Math.exp(-intensityCost / 3.8))),
      notes: ["有效支撑姿势较少，评分参考价值有限。"],
      disclaimer: "基于标准体型与二维岩壁的估算，非真实体能测量。",
    };
  }

  const feasScores = feasSteps.map((s) => s.score);
  const stabScores = stabSteps.map((s) => s.score);
  const feasibility = roundScore(
    feasScores.length === 0
      ? 70
      : 0.55 * Math.min(...feasScores) + 0.45 * mean(feasScores),
  );
  const stability = roundScore(
    stabScores.length === 0
      ? 70
      : 0.5 * Math.min(...stabScores) + 0.5 * mean(stabScores),
  );

  // 换点累计的软饱和：中等解法大约落在 35–65
  const intensity = roundScore(100 * (1 - Math.exp(-intensityCost / 5.2)));

  const notes: string[] = [];
  const worstFeas = [...feasSteps].sort((a, b) => a.score - b.score)[0];
  if (worstFeas && worstFeas.score < 75 && worstFeas.limb) {
    const pct = Math.round(worstFeas.stretch * 100);
    const over = worstFeas.stretch >= HARD_STRETCH;
    notes.push(
      `第 ${worstFeas.index} 拍${LIMB_LABELS[worstFeas.limb]}伸展约臂/腿长的 ${pct}%` +
        (over ? "，接近或超出舒适可达（也可能是脚没跟上）" : "，偏吃力"),
    );
  }
  const worstStab = [...stabSteps].sort((a, b) => a.score - b.score)[0];
  if (worstStab && worstStab.score < 55) {
    notes.push(`第 ${worstStab.index} 拍支撑偏少或重心偏离支撑区，稳定性最低`);
  }
  if (intensity >= 70 && maxAtomStep > 0) {
    notes.push(`累计负荷偏高；第 ${maxAtomStep} 拍单步消耗最大`);
  } else if (intensity <= 35 && steps.length >= 3) {
    notes.push("累计换点距离不大，整体体力需求偏低");
  }
  if (notes.length === 0) {
    notes.push("各拍伸展与支撑都较均衡，未出现明显薄弱环节");
  }

  return {
    feasibility,
    stability,
    intensity,
    notes: notes.slice(0, 3),
    disclaimer: "基于标准体型与二维岩壁的估算，未计入身高臂展、墙倾角与抓握难度。",
  };
}
