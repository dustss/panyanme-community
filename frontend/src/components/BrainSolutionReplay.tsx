import { useEffect, useMemo, useState } from "react";
import { BrainClimbWall, LIMB_COLORS } from "./BrainClimbWall";
import type { BrainStep, PuzzleHold } from "../types";
import { isBrainChord } from "../types";
import {
  stepLabel,
  stepMoves,
  replay,
  replayFacingAway,
} from "../utils/brainClimbing";

export const REPLAY_INTERVAL_MS = 950;

/** 正在回放的解法。step = 已经走完的步数，0 表示还没上墙 */
export type ReplayState = {
  label: string;
  moves: BrainStep[];
  step: number;
  playing: boolean;
  /** 回放时假人的头换成这条解法作者的头像 */
  avatarUrl?: string | null;
};

/** 与回放条 / 解法列表一致的一步底色：单肢用肢体色，同时动作用天蓝，转身用灰。 */
export function stepChipColor(step: BrainStep): string {
  const atoms = stepMoves(step);
  if (atoms.length === 0) return "#94a3b8";
  if (atoms.length === 1) return LIMB_COLORS[atoms[0].limb];
  return "#38bdf8";
}

export function ReplayBar({
  state,
  onStep,
  onTogglePlay,
  onClose,
  tone = "dark",
}: {
  state: ReplayState;
  onStep: (step: number) => void;
  onTogglePlay: () => void;
  onClose: () => void;
  /** 详情页浅色 / 脑攀页深色 */
  tone?: "dark" | "light";
}) {
  const { moves, step, playing, label } = state;
  const current = step > 0 ? moves[step - 1] : null;
  const done = step >= moves.length;
  const currentText = current ? stepLabel(current) : null;

  const shell =
    tone === "dark"
      ? "rounded-xl bg-slate-800/70 p-3 ring-1 ring-slate-700"
      : "rounded-xl border border-ink-200 bg-white p-3";
  const titleCls = tone === "dark" ? "text-slate-100" : "text-ink-900";
  const mutedCls = tone === "dark" ? "text-slate-400" : "text-ink-500";
  const btnCls =
    tone === "dark"
      ? "rounded bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 ring-1 ring-slate-700 disabled:opacity-40"
      : "rounded border border-ink-200 bg-ink-50 px-2.5 py-1.5 text-xs text-ink-800 disabled:opacity-40";
  const chipIdle =
    tone === "dark" ? "text-slate-500 ring-1 ring-slate-700" : "text-ink-400 ring-1 ring-ink-200";

  return (
    <div className={`mt-3 ${shell}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className={`truncate text-sm font-bold ${titleCls}`}>{label}</div>
          <div className={`text-[11px] ${mutedCls}`}>
            {currentText
              ? `第 ${step} / ${moves.length} 步 · ${currentText}`
              : `共 ${moves.length} 步，还没上墙`}
          </div>
        </div>
        <button onClick={onClose} className={`shrink-0 text-xs underline ${mutedCls}`}>
          收起
        </button>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onStep(Math.max(0, step - 1))}
          disabled={step === 0}
          className={btnCls}
        >
          上一步
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          className="flex-1 rounded bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950"
        >
          {playing ? "暂停" : done ? "重播" : "播放"}
        </button>
        <button
          type="button"
          onClick={() => onStep(Math.min(moves.length, step + 1))}
          disabled={done}
          className={btnCls}
        >
          下一步
        </button>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {moves.map((m, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onStep(i + 1)}
            className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
              i < step ? "text-slate-900" : chipIdle
            } ${i === step - 1 ? "ring-2 ring-amber-300" : ""}`}
            style={i < step ? { background: stepChipColor(m) } : undefined}
            title={stepLabel(m)}
          >
            {isBrainChord(m) ? `同时×${m.simultaneous.length}` : stepLabel(m)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 回放步进状态：线路详情首图与内嵌回放共用 */
export function useBrainReplay(
  moves: BrainStep[],
  label: string,
  avatarUrl?: string | null,
) {
  const [state, setState] = useState<ReplayState>(() => ({
    label,
    moves,
    step: 0,
    playing: moves.length > 0,
    avatarUrl,
  }));

  useEffect(() => {
    setState({
      label,
      moves,
      step: 0,
      playing: moves.length > 0,
      avatarUrl,
    });
  }, [label, moves, avatarUrl]);

  useEffect(() => {
    if (!state.playing) return;
    if (state.step >= state.moves.length) {
      setState((s) => ({ ...s, playing: false }));
      return;
    }
    const timer = window.setTimeout(() => {
      setState((s) => (s.playing ? { ...s, step: s.step + 1 } : s));
    }, REPLAY_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  const body = useMemo(
    () => replay(state.moves.slice(0, state.step)),
    [state.moves, state.step],
  );
  const facingAway = useMemo(
    () => replayFacingAway(state.moves.slice(0, state.step)),
    [state.moves, state.step],
  );
  const current = state.step > 0 ? state.moves[state.step - 1] : null;
  const atoms = current ? stepMoves(current) : [];
  const spotlightOrdinals = atoms
    .filter((m) => (m.kind ?? "hold") === "hold" && m.hold != null)
    .map((m) => m.hold!);
  const spotlightWalls = atoms
    .filter((m) => m.kind === "wall")
    .map((m) => ({ x: m.x ?? 0, y: m.y ?? 0 }));
  const spotlightLimbs = atoms.map((m) => m.limb);

  return {
    state,
    body,
    facingAway,
    spotlightOrdinals,
    spotlightWalls,
    spotlightLimbs,
    setStep: (step: number) => setState((s) => ({ ...s, step, playing: false })),
    togglePlay: () =>
      setState((s) => ({
        ...s,
        playing: !s.playing,
        step: s.playing ? s.step : s.step >= s.moves.length ? 0 : s.step,
      })),
  };
}

type Props = {
  imageUrl: string;
  holds: PuzzleHold[];
  moves: BrainStep[];
  label: string;
  avatarUrl?: string | null;
  onClose: () => void;
};

/** 线路详情时间线遗留：岩壁 + 回放控件一体（首图回放优先用 HeroBrainReplay） */
export function BrainSolutionReplay({
  imageUrl,
  holds,
  moves,
  label,
  avatarUrl,
  onClose,
}: Props) {
  const replayCtl = useBrainReplay(moves, label, avatarUrl);

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-ink-200 bg-ink-50">
      <BrainClimbWall
        imageUrl={imageUrl}
        holds={holds}
        body={replayCtl.body}
        facingAway={replayCtl.facingAway}
        spotlightOrdinals={replayCtl.spotlightOrdinals}
        spotlightWalls={replayCtl.spotlightWalls}
        spotlightLimbs={replayCtl.spotlightLimbs}
        avatarUrl={avatarUrl ?? null}
        figureVisible
        disabled
      />
      <div className="px-2 pb-2">
        <ReplayBar
          state={replayCtl.state}
          tone="light"
          onStep={replayCtl.setStep}
          onTogglePlay={replayCtl.togglePlay}
          onClose={onClose}
        />
      </div>
    </div>
  );
}

/** 详情页首图区域的脑攀回放 */
export function HeroBrainReplay({
  imageUrl,
  holds,
  moves,
  label,
  avatarUrl,
  onClose,
}: Props) {
  const replayCtl = useBrainReplay(moves, label, avatarUrl);

  return (
    <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white">
      <BrainClimbWall
        imageUrl={imageUrl}
        holds={holds}
        body={replayCtl.body}
        facingAway={replayCtl.facingAway}
        spotlightOrdinals={replayCtl.spotlightOrdinals}
        spotlightWalls={replayCtl.spotlightWalls}
        spotlightLimbs={replayCtl.spotlightLimbs}
        avatarUrl={avatarUrl ?? null}
        figureVisible
        disabled
      />
      <div className="px-2 pb-2">
        <ReplayBar
          state={replayCtl.state}
          tone="light"
          onStep={replayCtl.setStep}
          onTogglePlay={replayCtl.togglePlay}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
