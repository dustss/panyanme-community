/**
 * 脑攀评分冒烟：用 npx tsx 直接跑 TS 源码做断言。
 *   cd frontend && npx --yes tsx scripts/check_brain_eval.mjs
 */
import assert from "node:assert/strict";
import { evaluateBrainSolution } from "../src/utils/brainSolutionEval.ts";

function hold(ordinal, cx, cy, role = "normal") {
  return {
    ordinal,
    polygon: [
      [cx - 0.02, cy - 0.02],
      [cx + 0.02, cy - 0.02],
      [cx + 0.02, cy + 0.02],
      [cx - 0.02, cy + 0.02],
    ],
    cx,
    cy,
    bbox_x: cx - 0.02,
    bbox_y: cy - 0.02,
    bbox_w: 0.04,
    bbox_h: 0.04,
    role,
  };
}

const holds = [
  hold(1, 0.42, 0.82, "start"),
  hold(2, 0.58, 0.82, "start"),
  hold(3, 0.40, 0.55),
  hold(4, 0.60, 0.55),
  hold(5, 0.45, 0.35),
  hold(6, 0.55, 0.22, "finish"),
];

/** 手脚依次跟上的紧凑解法 */
const compact = [
  { limb: "LF", kind: "hold", hold: 1 },
  { limb: "RF", kind: "hold", hold: 2 },
  { limb: "LH", kind: "hold", hold: 3 },
  { limb: "RH", kind: "hold", hold: 4 },
  { limb: "LF", kind: "hold", hold: 3 },
  { limb: "RF", kind: "hold", hold: 4 },
  { limb: "LH", kind: "hold", hold: 5 },
  { limb: "RH", kind: "hold", hold: 6 },
];

/** 脚留在起步点，手直接够顶 */
const overreach = [
  { limb: "LF", kind: "hold", hold: 1 },
  { limb: "RF", kind: "hold", hold: 2 },
  { limb: "LH", kind: "hold", hold: 6 },
];

/** 只有双手吊着 */
const hang = [
  { limb: "LH", kind: "hold", hold: 5 },
  { limb: "RH", kind: "hold", hold: 6 },
];

const a = evaluateBrainSolution(compact, holds);
const b = evaluateBrainSolution(overreach, holds);
const c = evaluateBrainSolution(hang, holds);

assert.ok(a && b && c);
assert.ok(a.feasibility > b.feasibility + 15, `feas ${a.feasibility} >> ${b.feasibility}`);
assert.ok(a.stability > c.stability + 15, `stab ${a.stability} >> ${c.stability}`);
assert.ok(a.intensity > 20 && a.intensity < 85, `intensity in mid range: ${a.intensity}`);
assert.ok(a.feasibility >= 50, `compact should look reasonably feasible: ${a.feasibility}`);
assert.ok(b.feasibility < 50, `overreach should look hard: ${b.feasibility}`);
assert.match(a.disclaimer, /标准体型/);

console.log("brainSolutionEval ok", {
  compact: { f: a.feasibility, s: a.stability, i: a.intensity, notes: a.notes },
  overreach: { f: b.feasibility, s: b.stability, i: b.intensity, notes: b.notes },
  hang: { f: c.feasibility, s: c.stability, i: c.intensity, notes: c.notes },
});
