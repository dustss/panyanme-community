import type { BrainChord, BrainMove, BrainStep, ContactKind, Limb, PuzzleHold } from "../types";
import { isBrainChord, isBrainTurn } from "../types";

export const LIMBS: Limb[] = ["LH", "RH", "LF", "RF"];
export const HAND_LIMBS: Limb[] = ["LH", "RH"];
export const FOOT_LIMBS: Limb[] = ["LF", "RF"];

export const LIMB_LABELS: Record<Limb, string> = {
  LH: "左手",
  RH: "右手",
  LF: "左脚",
  RF: "右脚",
};

export const LIMB_SHORT: Record<Limb, string> = {
  LH: "左",
  RH: "右",
  LF: "左",
  RF: "右",
};

/**
 * 一只手/脚当前的接触状态。
 *
 * `free` 与 `null` 在画面上都是垂着的，区别在语义：`free` 是玩家主动松开、
 * 记进解法的一步（比如荡起来的那只脚）；`null` 是开局还没上过墙。
 */
export type Contact =
  | { kind: "hold"; hold: number }
  | { kind: "wall"; x: number; y: number }
  | { kind: "free" };

export const FREE_CONTACT: Contact = { kind: "free" };

/**
 * 墙面落点做共识聚合时的网格，必须与后端 `app/schemas/brain_climbing.py`
 * 的 `WALL_GRID_COLS / WALL_GRID_ROWS` 保持一致，热力方块才盖得准。
 */
export const WALL_GRID_COLS = 20;
export const WALL_GRID_ROWS = 28;
export const MAX_BRAIN_STEPS = 120;

/** 四肢当前各接触在哪；null 表示从未上墙 */
export type BodyState = Record<Limb, Contact | null>;

export const EMPTY_BODY: BodyState = { LH: null, RH: null, LF: null, RF: null };

export function isHand(limb: Limb): boolean {
  return limb === "LH" || limb === "RH";
}

/** 一步展开为单肢动作列表（组合步内按 limb 排序，与后端签名一致） */
export function stepMoves(step: BrainStep): BrainMove[] {
  if (isBrainTurn(step)) return [];
  if (isBrainChord(step)) {
    return [...step.simultaneous].sort((a, b) =>
      LIMBS.indexOf(a.limb) - LIMBS.indexOf(b.limb),
    );
  }
  return [step];
}

export function makeChord(moves: BrainMove[]): BrainChord {
  const byLimb = new Map<Limb, BrainMove>();
  for (const m of moves) byLimb.set(m.limb, m);
  return {
    simultaneous: LIMBS.filter((l) => byLimb.has(l)).map((l) => byLimb.get(l)!),
  };
}

/** 接触点在归一化坐标里的位置；悬空没有位置 */
export function contactPoint(
  contact: Contact | null,
  map: Map<number, PuzzleHold>,
): { x: number; y: number } | null {
  if (!contact) return null;
  if (contact.kind === "wall") return { x: contact.x, y: contact.y };
  if (contact.kind === "hold") {
    const h = map.get(contact.hold);
    return h ? { x: h.cx, y: h.cy } : null;
  }
  return null;
}

/** 这只肢体是不是正踩在某个岩点上 */
export function contactOrdinal(contact: Contact | null): number | null {
  return contact?.kind === "hold" ? contact.hold : null;
}

/** 墙面落点按与后端相同的 20×28 网格归并。 */
export function wallCell(x: number, y: number): [number, number] {
  return [
    Math.min(WALL_GRID_COLS - 1, Math.max(0, Math.floor(x * WALL_GRID_COLS))),
    Math.min(WALL_GRID_ROWS - 1, Math.max(0, Math.floor(y * WALL_GRID_ROWS))),
  ];
}

/** 归并键：判断两步是否落在同一处。 */
export function contactKey(contact: Contact | null): string {
  if (!contact) return "-";
  if (contact.kind === "hold") return `h${contact.hold}`;
  if (contact.kind === "free") return "free";
  const [gx, gy] = wallCell(contact.x, contact.y);
  return `w${gx},${gy}`;
}

/** 一步动作 → 接触状态。历史解法只有 `{limb, hold}`，缺省按岩点解释 */
export function moveContact(move: BrainMove): Contact {
  const kind: ContactKind = move.kind ?? "hold";
  if (kind === "wall") return { kind: "wall", x: move.x ?? 0, y: move.y ?? 0 };
  if (kind === "free") return FREE_CONTACT;
  return { kind: "hold", hold: move.hold ?? 0 };
}

/** 接触状态 → 一步动作（提交给后端的形状） */
export function contactMove(limb: Limb, contact: Contact): BrainMove {
  if (contact.kind === "hold") return { limb, kind: "hold", hold: contact.hold };
  if (contact.kind === "wall") return { limb, kind: "wall", x: contact.x, y: contact.y };
  return { limb, kind: "free" };
}

/** 步骤标签：`#5` / `墙面` / `松开`；组合步汇总 */
export function moveTargetLabel(move: BrainMove): string {
  const kind = move.kind ?? "hold";
  if (kind === "wall") return "墙面";
  if (kind === "free") return "松开";
  return `#${move.hold}`;
}

export function stepLabel(step: BrainStep): string {
  if (isBrainTurn(step)) return "转身";
  const parts = stepMoves(step).map(
    (m) => `${LIMB_LABELS[m.limb]}→${moveTargetLabel(m)}`,
  );
  if (parts.length === 1) return parts[0];
  return `同时 · ${parts.join(" · ")}`;
}

export function holdMap(holds: PuzzleHold[]): Map<number, PuzzleHold> {
  return new Map(holds.map((h) => [h.ordinal, h]));
}

/** 射线法判断点是否落在多边形内 */
function pointInPolygon(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * 命中测试。先判多边形内部；都没命中时退回「最近的质心」，
 * 因为手指点不准小脚点是移动端的常态，严格命中会让小岩点几乎无法选中。
 *
 * 吸附距离必须在等比空间里算：cx / cy 是各轴独立归一化的，直接用归一化坐标
 * 算距离，竖构图照片上纵向的实际吸附半径会比横向大一截，小脚点横向更难点中。
 * `aspect` = 图片宽 / 高。
 */
export function hitTest(
  holds: PuzzleHold[],
  x: number,
  y: number,
  aspect = 1,
  toleranceRadius = 0.045,
): PuzzleHold | null {
  for (const h of holds) {
    if (pointInPolygon(x, y, h.polygon)) return h;
  }
  let best: PuzzleHold | null = null;
  let bestDist = toleranceRadius;
  for (const h of holds) {
    const d = Math.hypot((h.cx - x) * aspect, h.cy - y);
    if (d < bestDist) {
      bestDist = d;
      best = h;
    }
  }
  return best;
}

function cyOf(body: BodyState, limb: Limb, map: Map<number, PuzzleHold>): number | null {
  return contactPoint(body[limb], map)?.y ?? null;
}

function cxOf(body: BodyState, limb: Limb, map: Map<number, PuzzleHold>): number | null {
  return contactPoint(body[limb], map)?.x ?? null;
}

/**
 * 身体的「腰线」：手脚之间的分界高度。目标高于腰线用手，低于腰线用脚。
 * 脚还没上墙时把脚线视作画面底部，这样开局的低点会被判成脚。
 */
function waistLine(body: BodyState, map: Map<number, PuzzleHold>): number {
  const handYs = HAND_LIMBS.map((l) => cyOf(body, l, map)).filter(
    (v): v is number => v != null,
  );
  const footYs = FOOT_LIMBS.map((l) => cyOf(body, l, map)).filter(
    (v): v is number => v != null,
  );
  const handY = handYs.length ? Math.max(...handYs) : 0;
  const footY = footYs.length ? Math.min(...footYs) : 1;
  // 偏向手侧：攀爬中手的移动远多于脚，分界线压低可减少「本想动手却判成脚」
  return handY + (footY - handY) * 0.62;
}

/** 在一对肢体中挑一只去够目标：避免交叉，其次让位置更差的那只先动 */
function pickSide(
  pair: [Limb, Limb],
  targetX: number,
  body: BodyState,
  map: Map<number, PuzzleHold>,
  targetOrdinal: number,
): Limb {
  const [left, right] = pair;
  const lx = cxOf(body, left, map);
  const rx = cxOf(body, right, map);

  // 已经站在目标上的那只不该再动，直接让另一只去
  if (contactOrdinal(body[left]) === targetOrdinal) return right;
  if (contactOrdinal(body[right]) === targetOrdinal) return left;

  if (lx == null) return left;
  if (rx == null) return right;

  // 目标在两只之外侧时，用近侧那只，避免出现交叉手
  if (targetX <= Math.min(lx, rx)) return left;
  if (targetX >= Math.max(lx, rx)) return right;

  // 目标夹在中间：让位置更低（更吃亏）的那只去够
  const ly = cyOf(body, left, map) ?? 1;
  const ry = cyOf(body, right, map) ?? 1;
  return ly >= ry ? left : right;
}

/**
 * 推断这一次点击应该移动哪只肢体。
 *
 * 开局两步固定给双手：抱石都是双手起步，先把手放好再谈脚。
 */
export function inferLimb(
  target: PuzzleHold,
  body: BodyState,
  map: Map<number, PuzzleHold>,
): Limb {
  if (body.LH == null || body.LH.kind === "free") return "LH";
  if (body.RH == null || body.RH.kind === "free") return "RH";

  const useHand = target.cy < waistLine(body, map);
  if (useHand) {
    return pickSide(["LH", "RH"], target.cx, body, map, target.ordinal);
  }
  if (body.LF == null && body.RF == null) {
    // 双脚都未上墙时按目标偏向哪侧决定先上哪只脚
    const handMid = ((cxOf(body, "LH", map) ?? 0.5) + (cxOf(body, "RH", map) ?? 0.5)) / 2;
    return target.cx <= handMid ? "LF" : "RF";
  }
  return pickSide(["LF", "RF"], target.cx, body, map, target.ordinal);
}

export function applyMove(
  body: BodyState,
  limb: Limb,
  contact: Contact,
): BodyState {
  return { ...body, [limb]: contact };
}

export function applyStep(body: BodyState, step: BrainStep): BodyState {
  let next = body;
  for (const m of stepMoves(step)) {
    next = applyMove(next, m.limb, moveContact(m));
  }
  return next;
}

/** 从头重放动作序列，得到任意步数下的身体状态；撤销就是重放少一步 */
export function replay(steps: BrainStep[]): BodyState {
  let body = { ...EMPTY_BODY };
  for (const s of steps) body = applyStep(body, s);
  return body;
}

/** 开局面朝墙；每个转身动作切换一次朝向。 */
export function replayFacingAway(steps: BrainStep[]): boolean {
  let facingAway = false;
  for (const step of steps) {
    if (isBrainTurn(step)) facingAway = !facingAway;
  }
  return facingAway;
}

export type StepEditResult =
  | { ok: true; steps: BrainStep[] }
  | { ok: false; reason: string };

function stepContactMap(step: BrainStep): Map<Limb, string> {
  return new Map(stepMoves(step).map((move) => [move.limb, contactKey(moveContact(move))]));
}

/** 与后端 SolutionSubmit 一致：相邻两拍不能让同一肢体停在同一处。 */
export function adjacentRepeatReason(previous: BrainStep, next: BrainStep): string | null {
  const before = stepContactMap(previous);
  for (const [limb, key] of stepContactMap(next)) {
    if (before.get(limb) === key) {
      return `${LIMB_LABELS[limb]}已经在这里了`;
    }
  }
  return null;
}

export function stepSequenceError(steps: BrainStep[]): string | null {
  if (steps.length > MAX_BRAIN_STEPS) return `一份解法最多记录 ${MAX_BRAIN_STEPS} 拍`;
  let current = new Map<Limb, string>();
  for (let i = 0; i < steps.length; i += 1) {
    const next = stepContactMap(steps[i]);
    for (const [limb, key] of next) {
      if (current.get(limb) === key) {
        return `第 ${i + 1} 拍无效：${LIMB_LABELS[limb]}已经在这里了`;
      }
    }
    current = new Map(current);
    for (const [limb, key] of next) current.set(limb, key);
  }
  return null;
}

/** 追加一拍；无意义重复和超长序列在发请求前就给出可读反馈。 */
export function appendStep(steps: BrainStep[], step: BrainStep): StepEditResult {
  if (steps.length >= MAX_BRAIN_STEPS) {
    return { ok: false, reason: `一份解法最多记录 ${MAX_BRAIN_STEPS} 拍` };
  }
  const next = [...steps, step];
  const sequenceError = stepSequenceError(next);
  if (sequenceError) return { ok: false, reason: sequenceError };
  return { ok: true, steps: next };
}

/**
 * 把连续几拍合成一个同时动作。
 * 非连续动作无法在不改变时间顺序的前提下合并，因此这里只接受闭区间。
 */
export function mergeStepRange(
  steps: BrainStep[],
  startIndex: number,
  endIndex: number,
): StepEditResult {
  if (
    startIndex < 0 ||
    endIndex >= steps.length ||
    startIndex >= endIndex
  ) {
    return { ok: false, reason: "请选择至少两个连续动作" };
  }
  const selected = steps.slice(startIndex, endIndex + 1);
  if (selected.some(isBrainTurn)) {
    return { ok: false, reason: "转身是独立动作，不能与手脚动作合并" };
  }
  const atoms = selected.flatMap(stepMoves);
  if (atoms.length > LIMBS.length) {
    return { ok: false, reason: "同一拍最多同时移动四肢" };
  }
  const limbs = atoms.map((move) => move.limb);
  if (new Set(limbs).size !== limbs.length) {
    return { ok: false, reason: "同一只手或脚不能在同一拍去两个位置" };
  }
  const next = [
    ...steps.slice(0, startIndex),
    makeChord(atoms),
    ...steps.slice(endIndex + 1),
  ];
  const sequenceError = stepSequenceError(next);
  if (sequenceError) return { ok: false, reason: sequenceError };
  return { ok: true, steps: next };
}

/** 把一个同时动作拆回按肢体排序的连续单拍。 */
export function splitStepAt(steps: BrainStep[], index: number): StepEditResult {
  const step = steps[index];
  if (!step || !isBrainChord(step)) return { ok: false, reason: "这一拍不是同时动作" };
  const next = [...steps.slice(0, index), ...stepMoves(step), ...steps.slice(index + 1)];
  const sequenceError = stepSequenceError(next);
  if (sequenceError) return { ok: false, reason: sequenceError };
  return { ok: true, steps: next };
}

/** 把一拍拖到新位置（toIndex 为落点插入下标，可等于 length）。 */
export function reorderStep(
  steps: BrainStep[],
  fromIndex: number,
  toIndex: number,
): StepEditResult {
  if (
    fromIndex < 0 ||
    fromIndex >= steps.length ||
    toIndex < 0 ||
    toIndex > steps.length
  ) {
    return { ok: false, reason: "无法移动到该位置" };
  }
  if (toIndex === fromIndex || toIndex === fromIndex + 1) {
    return { ok: true, steps };
  }
  const next = [...steps];
  const [moved] = next.splice(fromIndex, 1);
  const insertAt = toIndex > fromIndex ? toIndex - 1 : toIndex;
  next.splice(insertAt, 0, moved);
  const sequenceError = stepSequenceError(next);
  if (sequenceError) return { ok: false, reason: sequenceError };
  return { ok: true, steps: next };
}

/** 双手控制结束点才算完攀，与抱石的实际规则一致 */
export function isTopped(body: BodyState, holds: PuzzleHold[]): boolean {
  const finish = holds.find((h) => h.role === "finish");
  if (!finish) return false;
  return (
    contactOrdinal(body.LH) === finish.ordinal &&
    contactOrdinal(body.RH) === finish.ordinal
  );
}

/** 单手摸到结束点：提示再用另一只手确认 */
export function isFinishTouched(body: BodyState, holds: PuzzleHold[]): boolean {
  const finish = holds.find((h) => h.role === "finish");
  if (!finish) return false;
  return (
    contactOrdinal(body.LH) === finish.ordinal ||
    contactOrdinal(body.RH) === finish.ordinal
  );
}

/**
 * 抱石的起步：双手抓起步点，双脚蹬在起步点下方的墙面上。
 * 记为一步组合，回放时一拍到位。
 */
export function startingStance(holds: PuzzleHold[]): BrainStep[] {
  if (holds.length === 0) return [];
  const lowest = [...holds].sort((a, b) => b.cy - a.cy)[0];
  const starts = holds.filter((h) => h.role === "start");
  const startPair =
    starts.length >= 2
      ? [...starts].sort((a, b) => a.cx - b.cx).slice(0, 2)
      : [starts[0] ?? lowest, starts[0] ?? lowest];
  const [leftStart, rightStart] = startPair;
  const supportStart = [...starts, lowest].sort((a, b) => b.cy - a.cy)[0];
  const footY = Math.min(supportStart.cy + 0.1, 0.95);
  const spread = 0.09;
  return [
    makeChord([
      { limb: "LH", kind: "hold", hold: leftStart.ordinal },
      { limb: "RH", kind: "hold", hold: rightStart.ordinal },
      { limb: "LF", kind: "wall", x: Math.max(0.02, leftStart.cx - spread), y: footY },
      { limb: "RF", kind: "wall", x: Math.min(0.98, rightStart.cx + spread), y: footY },
    ]),
  ];
}

/** 哪些肢体正踩在这个岩点上（同一岩点可能被多只肢体占用） */
export function limbsOn(body: BodyState, ordinal: number): Limb[] {
  return LIMBS.filter((l) => contactOrdinal(body[l]) === ordinal);
}

/** 一步的归并签名：转身 / 各肢接触键（与解法签名原子一致）。 */
export function stepSignature(step: BrainStep): string {
  if (isBrainTurn(step)) return "turn";
  const atoms = stepMoves(step).map(
    (m) => `${m.limb}:${contactKey(moveContact(m))}`,
  );
  return atoms.join("|");
}

export type DiffWallCell = { gx: number; gy: number; cx: number; cy: number };

export type AlignedStepDiff = {
  kind: "same" | "change" | "onlyA" | "onlyB";
  aIndex: number | null;
  bIndex: number | null;
  aStep: BrainStep | null;
  bStep: BrainStep | null;
};

export type SolutionDiff = {
  sharedHolds: number[];
  onlyAHolds: number[];
  onlyBHolds: number[];
  sharedWalls: DiffWallCell[];
  onlyAWalls: DiffWallCell[];
  onlyBWalls: DiffWallCell[];
  aligned: AlignedStepDiff[];
  differentStepCount: number;
  summary: string;
};

function collectContacts(steps: BrainStep[]): {
  holds: Set<number>;
  walls: Map<string, DiffWallCell>;
} {
  const holds = new Set<number>();
  const walls = new Map<string, DiffWallCell>();
  for (const step of steps) {
    for (const m of stepMoves(step)) {
      const c = moveContact(m);
      if (c.kind === "hold") {
        holds.add(c.hold);
      } else if (c.kind === "wall") {
        const [gx, gy] = wallCell(c.x, c.y);
        const key = `${gx},${gy}`;
        if (!walls.has(key)) {
          walls.set(key, {
            gx,
            gy,
            cx: (gx + 0.5) / WALL_GRID_COLS,
            cy: (gy + 0.5) / WALL_GRID_ROWS,
          });
        }
      }
    }
  }
  return { holds, walls };
}

function setDiff<T>(a: Set<T>, b: Set<T>): { shared: T[]; onlyA: T[]; onlyB: T[] } {
  const shared: T[] = [];
  const onlyA: T[] = [];
  const onlyB: T[] = [];
  for (const v of a) {
    if (b.has(v)) shared.push(v);
    else onlyA.push(v);
  }
  for (const v of b) {
    if (!a.has(v)) onlyB.push(v);
  }
  return { shared, onlyA, onlyB };
}

/** 对两串步骤签名做 LCS，得到逐步对齐（用于对比时间线）。 */
function alignStepSignatures(aSigs: string[], bSigs: string[]): AlignedStepDiff[] {
  const n = aSigs.length;
  const m = bSigs.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      if (aSigs[i - 1] === bSigs[j - 1]) dp[i][j] = dp[i - 1][j - 1] + 1;
      else dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const matched: Array<{ i: number; j: number }> = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (aSigs[i - 1] === bSigs[j - 1]) {
      matched.push({ i: i - 1, j: j - 1 });
      i -= 1;
      j -= 1;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) i -= 1;
    else j -= 1;
  }
  matched.reverse();

  const out: AlignedStepDiff[] = [];
  let ai = 0;
  let bi = 0;
  for (const match of matched) {
    while (ai < match.i && bi < match.j) {
      out.push({
        kind: "change",
        aIndex: ai,
        bIndex: bi,
        aStep: null,
        bStep: null,
      });
      ai += 1;
      bi += 1;
    }
    while (ai < match.i) {
      out.push({ kind: "onlyA", aIndex: ai, bIndex: null, aStep: null, bStep: null });
      ai += 1;
    }
    while (bi < match.j) {
      out.push({ kind: "onlyB", aIndex: null, bIndex: bi, aStep: null, bStep: null });
      bi += 1;
    }
    out.push({ kind: "same", aIndex: ai, bIndex: bi, aStep: null, bStep: null });
    ai += 1;
    bi += 1;
  }
  while (ai < n && bi < m) {
    out.push({ kind: "change", aIndex: ai, bIndex: bi, aStep: null, bStep: null });
    ai += 1;
    bi += 1;
  }
  while (ai < n) {
    out.push({ kind: "onlyA", aIndex: ai, bIndex: null, aStep: null, bStep: null });
    ai += 1;
  }
  while (bi < m) {
    out.push({ kind: "onlyB", aIndex: null, bIndex: bi, aStep: null, bStep: null });
    bi += 1;
  }
  return out;
}

function formatHoldList(ordinals: number[]): string {
  if (ordinals.length === 0) return "";
  const shown = ordinals.slice(0, 4).map((o) => `#${o}`);
  if (ordinals.length > 4) shown.push(`等${ordinals.length}个`);
  return shown.join("、");
}

/** 对比两套解法：接触集合差 + 逐步对齐 + 一句摘要。 */
export function diffSolutions(a: BrainStep[], b: BrainStep[]): SolutionDiff {
  const ca = collectContacts(a);
  const cb = collectContacts(b);
  const holdDiff = setDiff(ca.holds, cb.holds);
  const wallKeysA = new Set(ca.walls.keys());
  const wallKeysB = new Set(cb.walls.keys());
  const wallKeyDiff = setDiff(wallKeysA, wallKeysB);

  const aSigs = a.map(stepSignature);
  const bSigs = b.map(stepSignature);
  const aligned = alignStepSignatures(aSigs, bSigs).map((row) => ({
    ...row,
    aStep: row.aIndex != null ? a[row.aIndex] : null,
    bStep: row.bIndex != null ? b[row.bIndex] : null,
  }));
  const differentStepCount = aligned.filter((row) => row.kind !== "same").length;

  const parts: string[] = [];
  if (holdDiff.onlyA.length) parts.push(`A 独用 ${formatHoldList(holdDiff.onlyA)}`);
  if (holdDiff.onlyB.length) parts.push(`B 独用 ${formatHoldList(holdDiff.onlyB)}`);
  if (wallKeyDiff.onlyA.length || wallKeyDiff.onlyB.length) {
    parts.push(
      `墙面蹭点差异 A ${wallKeyDiff.onlyA.length} / B ${wallKeyDiff.onlyB.length}`,
    );
  }
  if (differentStepCount === 0 && parts.length === 0) {
    parts.push("两套动作序列完全相同");
  } else if (differentStepCount > 0) {
    parts.push(`${differentStepCount} 处步骤不同`);
  }

  return {
    sharedHolds: holdDiff.shared.sort((x, y) => x - y),
    onlyAHolds: holdDiff.onlyA.sort((x, y) => x - y),
    onlyBHolds: holdDiff.onlyB.sort((x, y) => x - y),
    sharedWalls: wallKeyDiff.shared.map((k) => ca.walls.get(k)!),
    onlyAWalls: wallKeyDiff.onlyA.map((k) => ca.walls.get(k)!),
    onlyBWalls: wallKeyDiff.onlyB.map((k) => cb.walls.get(k)!),
    aligned,
    differentStepCount,
    summary: parts.join("；"),
  };
}

/** 相对基准解法：该步签名是否出现在基准里（用于列表弱化相同拍）。 */
export function stepUniqueAgainstBaseline(
  step: BrainStep,
  baseline: BrainStep[],
): boolean {
  const sig = stepSignature(step);
  return !baseline.some((s) => stepSignature(s) === sig);
}
