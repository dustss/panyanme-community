import { COMPARE_COLORS } from "./BrainClimbWall";
import { stepChipColor } from "./BrainSolutionReplay";
import type { BrainStep } from "../types";
import { isBrainChord } from "../types";
import {
  stepLabel,
  stepMoves,
  type AlignedStepDiff,
  type SolutionDiff,
} from "../utils/brainClimbing";

function chipText(step: BrainStep): string {
  return isBrainChord(step)
    ? `同时×${stepMoves(step).length}`
    : stepLabel(step);
}

function DiffChip({
  step,
  tone,
  mark,
}: {
  step: BrainStep;
  tone: "a" | "b" | "same";
  mark?: string;
}) {
  const ring =
    tone === "a"
      ? "ring-2 ring-cyan-300"
      : tone === "b"
        ? "ring-2 ring-amber-300"
        : "ring-1 ring-black/15 opacity-55";
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-900 ${ring}`}
      style={{ background: stepChipColor(step) }}
      title={stepLabel(step)}
    >
      {mark && <span className="opacity-80">{mark}</span>}
      {chipText(step)}
    </span>
  );
}

function AlignedRow({ row }: { row: AlignedStepDiff }) {
  if (row.kind === "same" && row.aStep) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <DiffChip step={row.aStep} tone="same" />
      </div>
    );
  }
  if (row.kind === "change" && row.aStep && row.bStep) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <DiffChip step={row.aStep} tone="a" mark="改" />
        <span className="text-[10px] text-slate-500">→</span>
        <DiffChip step={row.bStep} tone="b" />
      </div>
    );
  }
  if (row.kind === "onlyA" && row.aStep) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <DiffChip step={row.aStep} tone="a" mark="+" />
        <span className="text-[10px] text-slate-500">仅 A</span>
      </div>
    );
  }
  if (row.kind === "onlyB" && row.bStep) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <DiffChip step={row.bStep} tone="b" mark="+" />
        <span className="text-[10px] text-slate-500">仅 B</span>
      </div>
    );
  }
  return null;
}

export function BrainSolutionComparePanel({
  labelA,
  labelB,
  diff,
  onClose,
  onPlayA,
  onPlayB,
  tone = "dark",
  replaying = false,
}: {
  labelA: string;
  labelB: string;
  diff: SolutionDiff;
  onClose: () => void;
  onPlayA: () => void;
  onPlayB: () => void;
  tone?: "dark" | "light";
  /** 正在回放 A/B 时提示收起后回到差异图 */
  replaying?: boolean;
}) {
  const dark = tone === "dark";
  const shell = dark
    ? "rounded-xl bg-slate-800/70 p-3 ring-1 ring-slate-700"
    : "rounded-2xl border border-ink-200 bg-white p-3";
  const titleCls = dark ? "text-slate-100" : "text-ink-900";
  const mutedCls = dark ? "text-slate-400" : "text-ink-500";
  const bodyCls = dark ? "text-slate-300" : "text-ink-700";
  const borderCls = dark ? "border-slate-700" : "border-ink-100";
  const playA = dark
    ? "flex-1 rounded-lg bg-cyan-500/20 px-2 py-1.5 text-xs font-medium text-cyan-100 ring-1 ring-cyan-500/40"
    : "flex-1 rounded-lg bg-cyan-50 px-2 py-1.5 text-xs font-medium text-cyan-900 ring-1 ring-cyan-200";
  const playB = dark
    ? "flex-1 rounded-lg bg-amber-500/20 px-2 py-1.5 text-xs font-medium text-amber-100 ring-1 ring-amber-500/40"
    : "flex-1 rounded-lg bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-900 ring-1 ring-amber-200";

  return (
    <div className={shell}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className={`font-bold ${titleCls}`}>解法对比</h3>
          <p className={`mt-0.5 text-xs ${bodyCls}`}>{diff.summary}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`shrink-0 text-xs underline ${mutedCls}`}
        >
          结束对比
        </button>
      </div>

      {replaying && (
        <p className={`mt-2 rounded-lg px-2 py-1.5 text-[11px] ${
          dark
            ? "bg-slate-900/70 text-slate-300 ring-1 ring-slate-700"
            : "bg-ink-50 text-ink-600"
        }`}>
          正在回放其中一套 · 点回放条「收起」后回到差异标注
        </p>
      )}

      <div className={`mt-2 flex flex-wrap gap-3 text-[11px] ${bodyCls}`}>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm"
            style={{ background: COMPARE_COLORS.shared }}
          />
          共有
        </span>
        <span className="inline-flex items-center gap-1.5 text-cyan-700 dark:text-cyan-200">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm"
            style={{ background: COMPARE_COLORS.onlyA }}
          />
          仅 A · {labelA}
        </span>
        <span className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-200">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm"
            style={{ background: COMPARE_COLORS.onlyB }}
          />
          仅 B · {labelB}
        </span>
      </div>

      <div className="mt-2 flex gap-2">
        <button type="button" onClick={onPlayA} className={playA}>
          ▶ 回放 A
        </button>
        <button type="button" onClick={onPlayB} className={playB}>
          ▶ 回放 B
        </button>
      </div>

      <div className={`mt-3 max-h-56 space-y-1.5 overflow-y-auto border-t pt-3 ${borderCls}`}>
        <p className={`text-[11px] ${mutedCls}`}>步骤对齐（淡化=相同，描边=差异）</p>
        {diff.aligned.map((row, i) => (
          <AlignedRow key={i} row={row} />
        ))}
      </div>
    </div>
  );
}
