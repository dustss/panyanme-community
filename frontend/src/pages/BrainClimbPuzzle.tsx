import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { fetchConsensus, fetchPuzzle, parseSlotsFullError, submitSolution } from "../api/brainClimbing";
import type { SlotsFullDetail } from "../api/brainClimbing";
import { describeApiFailure, isApiUnauthorized } from "../api/client";
import { BrainClimbSurface } from "../components/BrainClimbSurface";
import { BrainClimbWall } from "../components/BrainClimbWall";
import { BrainMoveTimeline } from "../components/BrainMoveTimeline";
import { BrainSolutionComparePanel } from "../components/BrainSolutionComparePanel";
import {
  REPLAY_INTERVAL_MS,
  ReplayBar,
  stepChipColor,
  type ReplayState,
} from "../components/BrainSolutionReplay";
import { BrainSolutionEvalCard } from "../components/BrainSolutionEvalCard";
import { InlineAuthPanel } from "../components/InlineAuthPanel";
import { useAuth } from "../auth/AuthContext";
import type {
  BrainConsensus,
  BrainSolution,
  BrainStep,
  Limb,
  PuzzleDetail,
  PuzzleHold,
} from "../types";
import { isBrainChord } from "../types";
import {
  EMPTY_BODY,
  LIMBS,
  LIMB_LABELS,
  appendStep,
  contactMove,
  diffSolutions,
  holdMap,
  inferLimb,
  isFinishTouched,
  isTopped,
  replay,
  replayFacingAway,
  stepSequenceError,
  stepLabel,
  stepMoves,
  stepUniqueAgainstBaseline,
  type BodyState,
  type Contact,
  type SolutionDiff,
} from "../utils/brainClimbing";
import {
  evaluateBrainSolution,
  type BrainSolutionEval,
} from "../utils/brainSolutionEval";

const VERDICT_TEXT: Record<string, { label: string; hint: string; tone: string }> = {
  mainstream: {
    label: "主流解法",
    hint: "你和多数人想到一块去了，说明这条线的意图很清晰",
    tone: "bg-sky-500/15 text-sky-300 ring-sky-500/40",
  },
  variant: {
    label: "少数派",
    hint: "有人和你想法相同，但不是最常见的那条",
    tone: "bg-amber-500/15 text-amber-300 ring-amber-500/40",
  },
  original: {
    label: "独一份",
    hint: "目前还没有第二个人这样爬——可能是妙手，也可能是想歪了",
    tone: "bg-fuchsia-500/15 text-fuchsia-300 ring-fuchsia-500/40",
  },
};
const TIMED_SECONDS = 60;
const DRAFT_VERSION = 1;
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;

type BrainDraft = {
  version: number;
  moves: BrainStep[];
  startedAt: number | null;
};

function draftKey(routeId: string): string {
  return `brain-climb-draft:${routeId}`;
}

function readDraft(routeId: string): BrainDraft | null {
  try {
    const raw = window.sessionStorage.getItem(draftKey(routeId));
    return raw ? JSON.parse(raw) as BrainDraft : null;
  } catch {
    return null;
  }
}

function storeDraft(routeId: string, draft: BrainDraft): void {
  try {
    window.sessionStorage.setItem(draftKey(routeId), JSON.stringify(draft));
  } catch {
    // Safari 隐私模式或受限 WebView 可能禁用 storage；不影响当前页继续编辑。
  }
}

function clearDraft(routeId: string): void {
  try {
    window.sessionStorage.removeItem(draftKey(routeId));
  } catch {
    // 同上：storage 不可用时静默退化为仅保留内存草稿。
  }
}

export function BrainClimbPuzzle() {
  const { routeId = "" } = useParams();
  const { user, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const timedMode = searchParams.get("mode") === "timed";
  const [puzzle, setPuzzle] = useState<PuzzleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [moves, setMoves] = useState<BrainStep[]>([]);
  const [draftReady, setDraftReady] = useState(false);
  const [inspectionIndex, setInspectionIndex] = useState<number | null>(null);
  const [consensus, setConsensus] = useState<BrainConsensus | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [submitAfterAuth, setSubmitAfterAuth] = useState(false);
  const [replayState, setReplayState] = useState<ReplayState | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [activeSlotId, setActiveSlotId] = useState<string | null>(null);
  const [slotReplacePrompt, setSlotReplacePrompt] = useState<SlotsFullDetail | null>(null);
  const startedAt = useRef<number | null>(null);
  const submittingRef = useRef(false);
  const bootstrappedRoute = useRef<string | null>(null);
  const skipServerLoad = useRef(false);
  const [timedLeft, setTimedLeft] = useState<number | null>(timedMode ? TIMED_SECONDS : null);
  const [timedLocked, setTimedLocked] = useState(false);

  useEffect(() => {
    bootstrappedRoute.current = null;
    skipServerLoad.current = false;
    setDraftReady(false);
    setMoves([]);
    setInspectionIndex(null);
    setConsensus(null);
    setRevealing(false);
    setReplayState(null);
    setCompareIds([]);
    setActiveSlotId(null);
    setSlotReplacePrompt(null);
    setFeedback(null);
    setSubmitError(null);
    startedAt.current = null;
  }, [routeId]);

  useEffect(() => {
    if (authLoading) return;
    let alive = true;
    setLoading(true);
    fetchPuzzle(routeId)
      .then((p) => {
        if (!alive) return;
        setPuzzle(p);
        setLoadError(null);
      })
      .catch((err) => alive && setLoadError(describeApiFailure(err, "题目加载失败")))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [routeId, authLoading, user?.id]);

  useEffect(() => {
    if (!puzzle || puzzle.route_id !== routeId || loading || authLoading) return;
    if (bootstrappedRoute.current === routeId) return;

    const draft = readDraft(routeId);
    if (draft?.version === DRAFT_VERSION && Array.isArray(draft.moves) && draft.moves.length > 0) {
      setMoves(draft.moves);
      startedAt.current = draft.startedAt;
      setFeedback(`已恢复 ${draft.moves.length} 拍未交卷动作`);
    } else {
      const slots = puzzle.my_solutions?.length
        ? puzzle.my_solutions
        : puzzle.my_solution
          ? [puzzle.my_solution]
          : [];
      if (slots[0]?.moves?.length) {
        setMoves(slots[0].moves);
        setActiveSlotId(slots[0].id);
        startedAt.current = null;
        setFeedback(
          slots.length > 1
            ? `已加载解法 1/${slots.length}（${slots[0].move_count} 拍），可切换其他槽或继续修改`
            : `已加载你上次的 ${slots[0].move_count} 拍解法，可继续修改后交卷`,
        );
      } else {
        setMoves([]);
        setActiveSlotId(null);
        startedAt.current = null;
      }
    }
    bootstrappedRoute.current = routeId;
    setDraftReady(true);
  }, [puzzle, routeId, loading, authLoading]);

  // 先以游客进题、再登录：若本地无草稿且服务端有历史解法，补载一次
  useEffect(() => {
    if (!draftReady || !user || !puzzle || puzzle.route_id !== routeId) return;
    if (bootstrappedRoute.current !== routeId || skipServerLoad.current) return;
    if (moves.length > 0) return;
    const slots = puzzle.my_solutions?.length
      ? puzzle.my_solutions
      : puzzle.my_solution
        ? [puzzle.my_solution]
        : [];
    if (!slots[0]?.moves?.length) return;
    const draft = readDraft(routeId);
    if (draft?.version === DRAFT_VERSION && draft.moves.length > 0) return;
    setMoves(slots[0].moves);
    setActiveSlotId(slots[0].id);
    startedAt.current = null;
    setFeedback(`已加载你上次的 ${slots[0].move_count} 拍解法，可继续修改后交卷`);
  }, [draftReady, user, puzzle, routeId, moves.length]);

  useEffect(() => {
    if (!draftReady) return;
    if (moves.length === 0) {
      clearDraft(routeId);
      return;
    }
    const draft: BrainDraft = {
      version: DRAFT_VERSION,
      moves,
      startedAt: startedAt.current,
    };
    storeDraft(routeId, draft);
  }, [draftReady, moves, routeId]);

  const holds = puzzle?.holds ?? [];
  const map = useMemo(() => holdMap(holds), [holds]);
  const body: BodyState = useMemo(() => replay(moves), [moves]);
  const inspectedBody = useMemo(
    () => inspectionIndex == null ? null : replay(moves.slice(0, inspectionIndex + 1)),
    [inspectionIndex, moves],
  );
  const facingAway = useMemo(() => replayFacingAway(moves), [moves]);
  const inspectedFacingAway = useMemo(
    () =>
      inspectionIndex == null
        ? null
        : replayFacingAway(moves.slice(0, inspectionIndex + 1)),
    [inspectionIndex, moves],
  );
  const topped = isTopped(body, holds);
  const touchedFinish = isFinishTouched(body, holds);

  const markStarted = () => {
    if (startedAt.current == null) startedAt.current = Date.now();
  };

  const addStep = useCallback((step: BrainStep, message: string) => {
    setMoves((previous) => {
      const result = appendStep(previous, step);
      if (!result.ok) {
        setFeedback(null);
        setSubmitError(result.reason);
        return previous;
      }
      setInspectionIndex(null);
      setSubmitError(null);
      setFeedback(message);
      return result.steps;
    });
  }, []);

  const handlePick = useCallback(
    (hold: PuzzleHold) => {
      if (revealing || timedLocked) return;
      markStarted();
      const limb = inferLimb(hold, body, map);
      addStep(
        { limb, kind: "hold", hold: hold.ordinal },
        `已记录：${LIMB_LABELS[limb]}到 #${hold.ordinal}；如选错可在时间线里修改`,
      );
    },
    [addStep, body, map, revealing, timedLocked],
  );

  /** 拖动落点：肢体与接触类型都是玩家亲手指定的，不走推断 */
  const handlePlaceContact = useCallback(
    (limb: Limb, contact: Contact) => {
      if (revealing || timedLocked) return;
      markStarted();
      addStep(
        contactMove(limb, contact),
        `已记录：${LIMB_LABELS[limb]}${contact.kind === "free" ? "松开" : "移动到新位置"}`,
      );
    },
    [addStep, revealing, timedLocked],
  );

  /** 不拖动也能松手：面板上每只已上墙的肢体都给一个「松开」 */
  const releaseLimb = useCallback(
    (limb: Limb) => {
      if (revealing || timedLocked) return;
      markStarted();
      addStep({ limb, kind: "free" }, `已记录：${LIMB_LABELS[limb]}松开`);
    },
    [addStep, revealing, timedLocked],
  );

  const turnAround = useCallback(() => {
    if (revealing || timedLocked) return;
    markStarted();
    addStep(
      { turn: "around" },
      facingAway ? "已转为面朝墙" : "已转为背对墙",
    );
  }, [addStep, facingAway, revealing, timedLocked]);

  // 限时读线：进入页面即开始 60s 倒计时，到点锁定并引导交卷
  useEffect(() => {
    if (!timedMode || revealing || loading) return;
    if (timedLeft == null) setTimedLeft(TIMED_SECONDS);
    if (timedLeft === 0) {
      setTimedLocked(true);
      return;
    }
    if (timedLeft == null || timedLocked) return;
    const t = setTimeout(() => setTimedLeft((s) => (s == null ? s : Math.max(0, s - 1))), 1000);
    return () => clearTimeout(t);
  }, [timedMode, timedLeft, timedLocked, revealing, loading]);

  const startReplay = useCallback(
    (label: string, source: BrainStep[], avatarUrl?: string | null, step = 0) => {
      if (source.length === 0) return;
      setReplayState({
        label,
        moves: source,
        step,
        playing: step < source.length,
        avatarUrl,
      });
    },
    [],
  );

  const replayBody = useMemo(
    () => (replayState ? replay(replayState.moves.slice(0, replayState.step)) : null),
    [replayState],
  );
  const replayFacingAwayState = useMemo(
    () =>
      replayState
        ? replayFacingAway(replayState.moves.slice(0, replayState.step))
        : null,
    [replayState],
  );
  const currentReplayStep =
    replayState && replayState.step > 0 ? replayState.moves[replayState.step - 1] : null;
  const replayAtoms = currentReplayStep ? stepMoves(currentReplayStep) : [];
  const replaySpotlightOrdinals = replayAtoms
    .filter((m) => (m.kind ?? "hold") === "hold" && m.hold != null)
    .map((m) => m.hold!);
  const replaySpotlightWalls = replayAtoms
    .filter((m) => m.kind === "wall")
    .map((m) => ({ x: m.x ?? 0, y: m.y ?? 0 }));
  const replaySpotlightLimbs = replayAtoms.map((m) => m.limb);
  const inspectedStep = inspectionIndex == null ? null : moves[inspectionIndex] ?? null;
  const inspectedAtoms = inspectedStep ? stepMoves(inspectedStep) : [];
  const inspectedOrdinals = inspectedAtoms
    .filter((move) => (move.kind ?? "hold") === "hold" && move.hold != null)
    .map((move) => move.hold!);
  const inspectedWalls = inspectedAtoms
    .filter((move) => move.kind === "wall")
    .map((move) => ({ x: move.x ?? 0, y: move.y ?? 0 }));
  const inspectedLimbs = inspectedAtoms.map((move) => move.limb);

  // 逐步推进：走到最后一步就停下，不循环——看完了自然会想回看某一步
  useEffect(() => {
    if (!replayState?.playing) return;
    if (replayState.step >= replayState.moves.length) {
      setReplayState((s) => (s ? { ...s, playing: false } : s));
      return;
    }
    const timer = setTimeout(() => {
      setReplayState((s) => (s && s.playing ? { ...s, step: s.step + 1 } : s));
    }, REPLAY_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [replayState]);

  const undo = () => {
    setMoves((prev) => prev.slice(0, -1));
    setInspectionIndex(null);
    setSubmitError(null);
    setFeedback("已撤销上一拍");
  };
  const reset = () => {
    if (!window.confirm("清空已经记录的全部动作？此操作无法撤销。")) return;
    skipServerLoad.current = true;
    setMoves([]);
    setActiveSlotId(null);
    setInspectionIndex(null);
    setSubmitError(null);
    setFeedback(null);
    startedAt.current = null;
    clearDraft(routeId);
  };

  const mySlots = useMemo(() => {
    if (!puzzle) return [] as BrainSolution[];
    if (puzzle.my_solutions?.length) return puzzle.my_solutions;
    return puzzle.my_solution ? [puzzle.my_solution] : [];
  }, [puzzle]);

  const loadSlot = useCallback((sol: BrainSolution) => {
    setMoves(sol.moves);
    setActiveSlotId(sol.id);
    setInspectionIndex(null);
    setReplayState(null);
    setSubmitError(null);
    startedAt.current = null;
    setFeedback(`已切换到解法（${sol.move_count} 拍）`);
  }, []);

  const performSubmit = useCallback(async (replaceSolutionId?: string) => {
    if (moves.length < 1 || submittingRef.current) return;
    const sequenceError = stepSequenceError(moves);
    if (sequenceError) {
      setSubmitError(sequenceError);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const elapsed = startedAt.current ? Date.now() - startedAt.current : undefined;
      const duration =
        elapsed != null && elapsed >= 0 && elapsed <= MAX_DURATION_MS ? elapsed : undefined;
      const data = await submitSolution(routeId, moves, duration, replaceSolutionId);
      setConsensus(data);
      setRevealing(true);
      setInspectionIndex(null);
      setSlotReplacePrompt(null);
      clearDraft(routeId);
      void fetchPuzzle(routeId).then((p) => setPuzzle(p)).catch(() => undefined);
    } catch (err) {
      const slotsFull = parseSlotsFullError(err);
      if (slotsFull) {
        setSlotReplacePrompt(slotsFull);
        setSubmitError(slotsFull.message);
      } else if (isApiUnauthorized(err)) {
        setShowAuth(true);
        setSubmitAfterAuth(true);
        setSubmitError("登录状态已失效，重新登录后会继续交卷；动作不会丢失。");
      } else {
        setSubmitError(describeApiFailure(err, "交卷失败"));
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [moves, routeId]);

  const submit = () => {
    if (moves.length < 1 || submittingRef.current || authLoading) return;
    if (!user) {
      setShowAuth(true);
      setSubmitAfterAuth(true);
      setSubmitError("登录后即可交卷，当前动作已自动保存。");
      return;
    }
    void performSubmit();
  };

  useEffect(() => {
    if (!user || !submitAfterAuth) return;
    setShowAuth(false);
    setSubmitAfterAuth(false);
    void performSubmit();
  }, [performSubmit, submitAfterAuth, user]);

  const peek = async () => {
    setSubmitError(null);
    try {
      const data = await fetchConsensus(routeId);
      setConsensus(data);
      setRevealing(true);
      setInspectionIndex(null);
    } catch (err) {
      setSubmitError(describeApiFailure(err, "查看解法失败"));
    }
  };

  // 优先用已交卷的解法；偷看共识时若本地还有草稿动作，也给出估算。
  // 分数以服务端落库值为准（与大家解法排序一致），说明文字仍用本地估算。
  const solutionEval = useMemo(() => {
    if (!revealing || holds.length === 0) return null;
    const source = consensus?.my_solution?.moves ?? moves;
    if (source.length === 0) return null;
    const local = evaluateBrainSolution(source, holds);
    if (!local) return null;
    const mine = consensus?.my_solution;
    if (
      mine &&
      mine.feasibility_score != null &&
      mine.stability_score != null &&
      mine.intensity_score != null
    ) {
      return {
        ...local,
        feasibility: mine.feasibility_score,
        stability: mine.stability_score,
        intensity: mine.intensity_score,
      };
    }
    return local;
  }, [consensus?.my_solution, holds, moves, revealing]);

  const comparePair = useMemo(() => {
    if (!consensus || compareIds.length !== 2) return null;
    const pool = [
      ...(consensus.solutions ?? []),
      ...consensus.popular,
      ...(consensus.my_solution ? [consensus.my_solution] : []),
    ];
    const byId = new Map(pool.map((s) => [s.id, s]));
    const a = byId.get(compareIds[0]);
    const b = byId.get(compareIds[1]);
    if (!a || !b) return null;
    return { a, b };
  }, [compareIds, consensus]);

  const compareDiff: SolutionDiff | null = useMemo(
    () => (comparePair ? diffSolutions(comparePair.a.moves, comparePair.b.moves) : null),
    [comparePair],
  );

  if (loading) {
    return (
      <BrainClimbSurface className="p-8 text-center text-slate-400">加载中…</BrainClimbSurface>
    );
  }
  if (loadError || !puzzle) {
    return (
      <BrainClimbSurface className="p-8 text-center">
        <p className="text-slate-300">{loadError ?? "题目不存在"}</p>
        <Link to="/brain" className="mt-4 inline-block text-sky-400 underline">
          返回题库
        </Link>
      </BrainClimbSurface>
    );
  }

  const wallBody = replayBody ?? inspectedBody ?? (revealing ? EMPTY_BODY : body);
  const wallOrdinals = replayState
    ? replaySpotlightOrdinals
    : inspectedStep
      ? inspectedOrdinals
      : [];
  const wallWalls = replayState
    ? replaySpotlightWalls
    : inspectedStep
      ? inspectedWalls
      : [];
  const wallLimbs = replayState
    ? replaySpotlightLimbs
    : inspectedStep
      ? inspectedLimbs
      : [];
  const wallFacingAway =
    replayFacingAwayState ?? inspectedFacingAway ?? facingAway;
  const wallEditingLocked =
    revealing || timedLocked || inspectionIndex != null || replayState != null;

  return (
    <BrainClimbSurface className="mx-auto max-w-3xl px-3 pb-28 pt-3">
      <Link
        to="/brain"
        className="mb-2 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
      >
        ← 返回题库
      </Link>

      <header className="mb-3 flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-bold text-slate-100">
            {puzzle.title || `${puzzle.gym_name} · ${puzzle.difficulty}`}
          </h1>
          <p className="truncate text-xs text-slate-400">
            {puzzle.gym_city} · {puzzle.gym_name}
            {puzzle.setter_name ? ` · 定线 ${puzzle.setter_name}` : ""}
            {puzzle.is_retired ? " · 已下架" : ""}
          </p>
        </div>
        <span className="shrink-0 rounded bg-slate-800 px-2 py-1 text-sm font-bold text-slate-200">
          {puzzle.difficulty}
        </span>
      </header>

      {timedMode && timedLeft != null && !revealing && (
        <div
          className={`mb-2 flex items-center justify-between rounded-lg px-3 py-2 text-sm ring-1 ${
            timedLocked
              ? "bg-rose-500/15 text-rose-200 ring-rose-500/40"
              : timedLeft <= 10
                ? "bg-amber-500/15 text-amber-200 ring-amber-500/40"
                : "bg-slate-800/80 text-slate-200 ring-slate-700"
          }`}
        >
          <span className="font-medium">限时读线 · 60 秒规划全序列</span>
          <span className="tabular-nums font-bold">
            {timedLocked ? "时间到 · 请交卷" : `${timedLeft}s`}
          </span>
        </div>
      )}

      <BrainClimbWall
        imageUrl={puzzle.image_url}
        imageAlt={`${puzzle.title || puzzle.difficulty} 脑攀线路岩壁`}
        facingAway={wallFacingAway}
        holds={holds}
        body={wallBody}
        onPickHold={wallEditingLocked ? undefined : handlePick}
        onPlaceContact={wallEditingLocked ? undefined : handlePlaceContact}
        heatmap={
          compareDiff || replayState || !revealing
            ? null
            : consensus?.hold_stats ?? null
        }
        wallHeatmap={
          compareDiff || replayState || !revealing
            ? null
            : consensus?.wall_stats ?? null
        }
        spotlightOrdinals={wallOrdinals}
        spotlightWalls={wallWalls}
        spotlightLimbs={wallLimbs}
        avatarUrl={replayState ? replayState.avatarUrl ?? null : user?.avatar_url ?? null}
        figureVisible={replayState ? true : compareDiff ? false : undefined}
        compareDiff={replayState ? null : compareDiff}
        disabled={wallEditingLocked}
      />

      {comparePair && compareDiff && (
        <div className="mt-3">
          <BrainSolutionComparePanel
            labelA={
              comparePair.a.author?.nickname ||
              comparePair.a.author_username ||
              "解法 A"
            }
            labelB={
              comparePair.b.author?.nickname ||
              comparePair.b.author_username ||
              "解法 B"
            }
            diff={compareDiff}
            replaying={Boolean(replayState)}
            onClose={() => {
              setCompareIds([]);
              setReplayState(null);
            }}
            onPlayA={() =>
              startReplay(
                `${comparePair.a.author?.nickname || comparePair.a.author_username || "A"} · ${comparePair.a.move_count}步`,
                comparePair.a.moves,
                comparePair.a.author?.avatar_url ?? comparePair.a.author_avatar_url,
              )
            }
            onPlayB={() =>
              startReplay(
                `${comparePair.b.author?.nickname || comparePair.b.author_username || "B"} · ${comparePair.b.move_count}步`,
                comparePair.b.moves,
                comparePair.b.author?.avatar_url ?? comparePair.b.author_avatar_url,
              )
            }
          />
        </div>
      )}

      {replayState && (
        <ReplayBar
          state={replayState}
          onStep={(step) =>
            setReplayState((s) => (s ? { ...s, step, playing: false } : s))
          }
          onTogglePlay={() =>
            setReplayState((s) =>
              s
                ? { ...s, playing: !s.playing, step: s.playing ? s.step : s.step >= s.moves.length ? 0 : s.step }
                : s,
            )
          }
          onClose={() => setReplayState(null)}
        />
      )}

      {revealing && consensus ? (
        <RevealPanel
          consensus={consensus}
          solutionEval={solutionEval}
          compareIds={compareIds}
          onCompareIdsChange={setCompareIds}
          onReplayMine={() => {
            setReplayState(null);
            setRevealing(false);
            setCompareIds([]);
          }}
          onPlay={startReplay}
          activeLabel={replayState?.label ?? null}
        />
      ) : (
        <SolvePanel
          body={body}
          moves={moves}
          topped={topped}
          touchedFinish={touchedFinish}
          submitting={submitting}
          authLoading={authLoading}
          timedLocked={timedLocked}
          solutionCount={puzzle.solution_count}
          feedback={feedback}
          submitError={submitError}
          inspectionIndex={inspectionIndex}
          facingAway={wallFacingAway}
          replaying={Boolean(replayState)}
          replayPlaying={Boolean(replayState?.playing)}
          mySlots={mySlots}
          activeSlotId={activeSlotId}
          onSelectSlot={loadSlot}
          onMovesChange={(next, message) => {
            markStarted();
            setMoves(next);
            setSubmitError(null);
            setFeedback(message);
          }}
          onInspect={setInspectionIndex}
          onRelease={releaseLimb}
          onTurn={turnAround}
          onUndo={undo}
          onReset={reset}
          onSubmit={submit}
          onPeek={peek}
          onPlayMine={() => {
            if (moves.length === 0 || timedLocked || submitting) return;
            if (replayState?.label === "我的动作") {
              setReplayState((s) =>
                s
                  ? {
                      ...s,
                      playing: !s.playing,
                      step: s.playing
                        ? s.step
                        : s.step >= s.moves.length
                          ? 0
                          : s.step,
                    }
                  : s,
              );
              return;
            }
            setInspectionIndex(null);
            startReplay("我的动作", moves, user?.avatar_url);
          }}
        />
      )}

      {slotReplacePrompt && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="选择要覆盖的解法"
        >
          <div className="w-full max-w-md rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-700">
            <h2 className="font-bold text-slate-100">已有 3 套解法</h2>
            <p className="mt-1 text-xs text-slate-400">
              {slotReplacePrompt.message}。选择要覆盖的一套（同动作序列会自动合并，不占新槽）。
            </p>
            <div className="mt-3 space-y-2">
              {slotReplacePrompt.slots.map((slot, i) => (
                <button
                  key={slot.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => void performSubmit(slot.id)}
                  className="flex w-full items-center justify-between rounded-lg bg-slate-800 px-3 py-2.5 text-left text-sm text-slate-100 ring-1 ring-slate-700 disabled:opacity-40"
                >
                  <span>
                    解法 {i + 1}
                    <span className="ml-2 text-xs text-slate-400">{slot.move_count} 拍</span>
                  </span>
                  <span className="text-xs text-sky-300">覆盖</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSlotReplacePrompt(null)}
              className="mt-3 w-full rounded-lg px-3 py-2 text-sm text-slate-400 underline"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {showAuth && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="登录后交卷"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-3">
            <div className="mb-2 flex items-center justify-between gap-3 px-1">
              <div>
                <h2 className="font-bold text-ink-900">登录后交卷</h2>
                <p className="text-xs text-ink-500">动作已保存，登录成功后会自动继续。</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAuth(false);
                  setSubmitAfterAuth(false);
                }}
                className="min-h-10 rounded-lg px-3 text-sm text-ink-600"
                aria-label="关闭登录面板"
              >
                关闭
              </button>
            </div>
            <InlineAuthPanel
              onSuccess={() => {
                setShowAuth(false);
                setFeedback("登录成功，正在交卷…");
              }}
            />
          </div>
        </div>
      )}
    </BrainClimbSurface>
  );
}

function UndoIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H14" />
    </svg>
  );
}

function SolvePanel(props: {
  body: BodyState;
  moves: BrainStep[];
  topped: boolean;
  touchedFinish: boolean;
  submitting: boolean;
  authLoading: boolean;
  timedLocked: boolean;
  solutionCount: number;
  feedback: string | null;
  submitError: string | null;
  inspectionIndex: number | null;
  facingAway: boolean;
  replaying: boolean;
  replayPlaying: boolean;
  mySlots: BrainSolution[];
  activeSlotId: string | null;
  onSelectSlot: (sol: BrainSolution) => void;
  onMovesChange: (moves: BrainStep[], message: string) => void;
  onInspect: (index: number | null) => void;
  onRelease: (l: Limb) => void;
  onTurn: () => void;
  onUndo: () => void;
  onReset: () => void;
  onSubmit: () => void;
  onPeek: () => void;
  onPlayMine: () => void;
}) {
  const {
    body, moves, topped, touchedFinish, submitting, authLoading, timedLocked, solutionCount,
    feedback, submitError, inspectionIndex, facingAway, replaying, replayPlaying,
    mySlots, activeSlotId, onSelectSlot,
    onMovesChange, onInspect, onRelease, onTurn, onUndo, onReset, onSubmit, onPeek, onPlayMine,
  } = props;

  const actionsLocked = timedLocked || submitting || inspectionIndex != null || replaying;

  const hint = topped
      ? "双手控制结束点，完攀！"
      : touchedFinish
        ? "单手已摸到结束点，再用另一只手确认才算完攀"
        : moves.length === 0
          ? "直接拖动假人的手脚到岩点；也可以点岩点，让系统帮你选择手脚"
          : "先自然记录动作；时间线可点选、长按拖动排序，多选后合并为同时";

  return (
    <>
      {mySlots.length > 1 && (
        <div className="mt-3 rounded-lg bg-slate-800/55 p-2 ring-1 ring-slate-700">
          <p className="mb-1.5 px-1 text-[11px] text-slate-400">
            我的解法（最多 3 套）· 点选切换
          </p>
          <div className="flex flex-wrap gap-1.5">
            {mySlots.map((sol, i) => {
              const active = activeSlotId === sol.id;
              return (
                <button
                  key={sol.id}
                  type="button"
                  disabled={actionsLocked}
                  onClick={() => onSelectSlot(sol)}
                  className={`min-h-9 rounded-lg px-3 text-xs font-medium disabled:opacity-40 ${
                    active
                      ? "bg-sky-500 text-slate-950"
                      : "bg-slate-900 text-slate-200 ring-1 ring-slate-700"
                  }`}
                >
                  解法 {i + 1} · {sol.move_count} 拍
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-3 rounded-lg bg-slate-800/55 p-2 ring-1 ring-slate-700">
        <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] text-slate-400">动作</span>
          <span className="text-[11px] text-slate-500">
            当前{facingAway ? "背对墙" : "面朝墙"}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={moves.length === 0 || submitting || timedLocked || replaying}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-slate-200 ring-1 ring-slate-700 disabled:opacity-40"
            aria-label="撤回上一步"
            title="撤回"
          >
            <UndoIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onTurn}
            disabled={actionsLocked}
            className="min-h-10 rounded-lg bg-slate-100 px-3 text-sm font-bold text-slate-900 disabled:opacity-40"
          >
            转身
          </button>
          {LIMBS.map((limb) => {
            const contact = body[limb];
            const canRelease = contact != null && contact.kind !== "free";
            return (
              <button
                key={limb}
                type="button"
                disabled={!canRelease || actionsLocked}
                onClick={() => onRelease(limb)}
                className="min-h-10 rounded-lg bg-slate-900 px-2.5 text-xs text-slate-200 ring-1 ring-slate-700 disabled:opacity-35"
                aria-label={`记录${LIMB_LABELS[limb]}松开`}
              >
                松开{LIMB_LABELS[limb]}
              </button>
            );
          })}
        </div>
      </div>

      <p className="mt-2 text-center text-xs text-slate-400">{hint}</p>

      {(feedback || submitError) && (
        <div
          className={`mt-3 rounded-lg px-3 py-2 text-xs ring-1 ${
            submitError
              ? "bg-rose-500/10 text-rose-200 ring-rose-500/40"
              : "bg-emerald-500/10 text-emerald-200 ring-emerald-500/30"
          }`}
          role={submitError ? "alert" : "status"}
          aria-live="polite"
        >
          {submitError ?? feedback}
        </div>
      )}

      <BrainMoveTimeline
        moves={moves}
        disabled={timedLocked || submitting || replaying}
        inspectionIndex={inspectionIndex}
        playing={replayPlaying}
        onChange={onMovesChange}
        onInspect={onInspect}
        onPlay={onPlayMine}
      />

      <div
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800 bg-slate-950/95 p-3 backdrop-blur"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto flex max-w-3xl items-center gap-2">
          <button
            onClick={onReset}
            disabled={moves.length === 0 || submitting || timedLocked || replaying}
            className="min-h-11 rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200 disabled:opacity-40"
          >
            重做
          </button>
          <button
            onClick={onSubmit}
            disabled={moves.length < 1 || submitting || authLoading}
            title={moves.length < 1 ? "先记录至少一拍动作" : undefined}
            className="min-h-11 flex-1 rounded-lg bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-40"
          >
            {authLoading
              ? "确认登录状态…"
              : submitting
              ? "交卷中…"
              : moves.length < 1
                ? "先记录动作"
                : topped
                  ? "完攀，看看别人怎么爬"
                  : "交卷"}
          </button>
          {solutionCount > 0 && (
            <button
              onClick={onPeek}
              disabled={submitting}
              className="min-h-11 rounded-lg px-2 py-2 text-xs text-slate-400 underline disabled:opacity-40"
            >
              看大家
            </button>
          )}
        </div>
      </div>
    </>
  );
}

type SolutionBrowseSort =
  | "popular"
  | "feasibility"
  | "stability"
  | "intensity_asc"
  | "intensity"
  | "moves"
  | "recent";

const SOLUTION_SORT_OPTIONS: { id: SolutionBrowseSort; label: string }[] = [
  { id: "popular", label: "主流" },
  { id: "feasibility", label: "可行性" },
  { id: "stability", label: "稳定性" },
  { id: "intensity_asc", label: "更省力" },
  { id: "intensity", label: "高强度" },
  { id: "moves", label: "少步数" },
  { id: "recent", label: "最新" },
];

function scoreOrNeg(v: number | null | undefined): number {
  return v == null ? -1 : v;
}

function sortBrainSolutions(
  items: BrainSolution[],
  sort: SolutionBrowseSort,
  popularIds: Set<string>,
): BrainSolution[] {
  const list = [...items];
  switch (sort) {
    case "popular":
      return list.sort((a, b) => {
        const ap = popularIds.has(a.id) ? 0 : 1;
        const bp = popularIds.has(b.id) ? 0 : 1;
        if (ap !== bp) return ap - bp;
        return scoreOrNeg(b.feasibility_score) - scoreOrNeg(a.feasibility_score);
      });
    case "feasibility":
      return list.sort(
        (a, b) => scoreOrNeg(b.feasibility_score) - scoreOrNeg(a.feasibility_score),
      );
    case "stability":
      return list.sort(
        (a, b) => scoreOrNeg(b.stability_score) - scoreOrNeg(a.stability_score),
      );
    case "intensity":
      return list.sort(
        (a, b) => scoreOrNeg(b.intensity_score) - scoreOrNeg(a.intensity_score),
      );
    case "intensity_asc":
      return list.sort((a, b) => {
        const ai = a.intensity_score;
        const bi = b.intensity_score;
        if (ai == null && bi == null) return 0;
        if (ai == null) return 1;
        if (bi == null) return -1;
        return ai - bi;
      });
    case "moves":
      return list.sort((a, b) => a.move_count - b.move_count);
    case "recent":
    default:
      return list.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
  }
}

function SolutionScoreChips({ sol }: { sol: BrainSolution }) {
  if (
    sol.feasibility_score == null &&
    sol.stability_score == null &&
    sol.intensity_score == null
  ) {
    return null;
  }
  return (
    <div className="mt-1 flex flex-wrap gap-1 text-[10px]">
      {sol.feasibility_score != null && (
        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
          可行 {sol.feasibility_score}
        </span>
      )}
      {sol.stability_score != null && (
        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">
          稳定 {sol.stability_score}
        </span>
      )}
      {sol.intensity_score != null && (
        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-200">
          强度 {sol.intensity_score}
        </span>
      )}
    </div>
  );
}

function RevealPanel({
  consensus,
  solutionEval,
  compareIds,
  onCompareIdsChange,
  onReplayMine,
  onPlay,
  activeLabel,
}: {
  consensus: BrainConsensus;
  solutionEval: BrainSolutionEval | null;
  compareIds: string[];
  onCompareIdsChange: (ids: string[]) => void;
  onReplayMine: () => void;
  onPlay: (label: string, moves: BrainStep[], avatarUrl?: string | null) => void;
  activeLabel: string | null;
}) {
  const [browseSort, setBrowseSort] = useState<SolutionBrowseSort>("popular");
  const verdict = consensus.my_verdict ? VERDICT_TEXT[consensus.my_verdict] : null;
  const footHolds = consensus.hold_stats
    .filter((h) => h.foot_count > h.hand_count * 2 && h.foot_count >= 2)
    .map((h) => h.ordinal);
  const handHolds = consensus.hold_stats
    .filter((h) => h.hand_count > h.foot_count * 2 && h.hand_count >= 2)
    .map((h) => h.ordinal);

  const popularIds = useMemo(
    () => new Set(consensus.popular.map((s) => s.id)),
    [consensus.popular],
  );
  const baseline = consensus.popular[0] ?? null;
  const browseList = useMemo(() => {
    const base =
      consensus.solutions && consensus.solutions.length > 0
        ? consensus.solutions
        : consensus.popular;
    return sortBrainSolutions(base, browseSort, popularIds);
  }, [browseSort, consensus.popular, consensus.solutions, popularIds]);

  const toggleCompare = (id: string) => {
    onCompareIdsChange(
      compareIds.includes(id)
        ? compareIds.filter((x) => x !== id)
        : compareIds.length >= 2
          ? [compareIds[1], id]
          : [...compareIds, id],
    );
  };

  const compareReady = compareIds.length === 2;

  return (
    <div className="mt-4 space-y-3 pb-4">
      {solutionEval && <BrainSolutionEvalCard eval={solutionEval} />}
      <div className="rounded-xl bg-slate-800/60 p-3 ring-1 ring-slate-700">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-slate-100">大家怎么爬</h2>
          <span className="text-xs text-slate-400">
            {consensus.solution_count} 份解法
            {consensus.completer_count > 0 && ` · ${consensus.completer_count} 人真爬过`}
          </span>
        </div>
        {consensus.solution_count === 0 ? (
          <p className="mt-2 text-sm text-slate-400">
            你是第一个解这道题的人，暂时还没有可对比的解法。
          </p>
        ) : (
          <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-slate-900/60 py-2">
              <dt className="text-[11px] text-slate-400">步数中位</dt>
              <dd className="text-lg font-bold text-slate-100">
                {consensus.move_count_median ?? "—"}
              </dd>
            </div>
            <div className="rounded-lg bg-slate-900/60 py-2">
              <dt className="text-[11px] text-slate-400">最省步</dt>
              <dd className="text-lg font-bold text-slate-100">
                {consensus.move_count_min ?? "—"}
              </dd>
            </div>
            <div className="rounded-lg bg-slate-900/60 py-2">
              <dt className="text-[11px] text-slate-400">我的步数</dt>
              <dd className="text-lg font-bold text-slate-100">
                {consensus.my_solution?.move_count ?? "—"}
              </dd>
            </div>
          </dl>
        )}
        {consensus.my_solution && (
          <button
            onClick={() =>
              onPlay(
                "我的解法",
                consensus.my_solution!.moves,
                consensus.my_solution!.author_avatar_url,
              )
            }
            className="mt-2 w-full rounded-lg bg-slate-900/70 px-3 py-2 text-xs text-slate-200 ring-1 ring-slate-700"
          >
            ▶ 回放我自己这一遍
          </button>
        )}
      </div>

      {verdict && (
        <div className={`rounded-xl p-3 ring-1 ${verdict.tone}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="font-bold">{verdict.label}</div>
            {consensus.my_rarity != null && (
              <span className="text-xs opacity-90">
                独特度 {Math.round(consensus.my_rarity * 100)}%
                <span className="ml-1 opacity-70">（同签占比越低越高）</span>
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs opacity-90">{verdict.hint}</p>
          {consensus.my_solution && baseline && consensus.my_solution.id !== baseline.id && (
            <button
              type="button"
              onClick={() =>
                onCompareIdsChange([consensus.my_solution!.id, baseline.id])
              }
              className="mt-2 rounded-lg bg-slate-950/30 px-3 py-1.5 text-xs font-medium ring-1 ring-white/20"
            >
              与主流解法对比差异
            </button>
          )}
        </div>
      )}

      {!verdict && consensus.my_solution && baseline && consensus.my_solution.id !== baseline.id && (
        <div className="rounded-xl bg-slate-800/60 p-3 ring-1 ring-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-300">把你的解法和当前主流并排看差异</p>
            <button
              type="button"
              onClick={() =>
                onCompareIdsChange([consensus.my_solution!.id, baseline.id])
              }
              className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950"
            >
              与主流对比
            </button>
          </div>
          {consensus.my_rarity != null && (
            <p className="mt-1.5 text-[11px] text-slate-400">
              独特度 {Math.round(consensus.my_rarity * 100)}%
            </p>
          )}
        </div>
      )}

      {(handHolds.length > 0 || footHolds.length > 0) && (
        <div className="rounded-xl bg-slate-800/60 p-3 text-sm ring-1 ring-slate-700">
          <h3 className="mb-1 font-bold text-slate-100">众人眼里的岩点属性</h3>
          <p className="text-xs text-slate-400">
            没有人显式标注过，这是从所有解法里统计出来的。
          </p>
          <div className="mt-2 space-y-1 text-xs">
            {handHolds.length > 0 && (
              <p className="text-orange-300">
                当手点用：{handHolds.map((o) => `#${o}`).join("、")}
              </p>
            )}
            {footHolds.length > 0 && (
              <p className="text-emerald-300">
                当脚点用：{footHolds.map((o) => `#${o}`).join("、")}
              </p>
            )}
          </div>
        </div>
      )}

      {browseList.length > 0 && (
        <div className="rounded-xl bg-slate-800/60 p-3 ring-1 ring-slate-700">
          <div className="mb-2 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-100">大家的解法</h3>
              <p className="mt-0.5 text-xs text-slate-400">
                点选两套对比差异；chips 相对主流淡化相同拍。
              </p>
            </div>
            {compareIds.length > 0 && (
              <button
                type="button"
                onClick={() => onCompareIdsChange([])}
                className="shrink-0 text-[11px] text-slate-400 underline"
              >
                清除选择
              </button>
            )}
          </div>
          <div
            className={`mb-3 rounded-lg px-2.5 py-2 text-[11px] ring-1 ${
              compareReady
                ? "bg-sky-500/15 text-sky-100 ring-sky-500/40"
                : "bg-slate-900/50 text-slate-400 ring-slate-700"
            }`}
          >
            {compareReady
              ? "已选 2 套 · 上方岩壁显示共有 / 仅 A / 仅 B"
              : compareIds.length === 1
                ? "再选一套解法开始对比"
                : "勾选两套解法即可对比"}
          </div>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {SOLUTION_SORT_OPTIONS.map((opt) => {
              const active = browseSort === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBrowseSort(opt.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                    active
                      ? "bg-sky-500 text-slate-950"
                      : "bg-slate-900/70 text-slate-300 ring-1 ring-slate-700"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="space-y-2">
            {browseList.map((sol, i) => {
              const authorName =
                sol.author?.nickname || sol.author_username || "解法";
              const label = `${authorName} · ${sol.move_count}步`;
              const active = activeLabel === label;
              const selected = compareIds.includes(sol.id);
              const compareSlot =
                compareIds[0] === sol.id ? "A" : compareIds[1] === sol.id ? "B" : null;
              const profilePath = sol.author?.username
                ? `/u/${encodeURIComponent(sol.author.username)}`
                : sol.author_username
                  ? `/u/${encodeURIComponent(sol.author_username)}`
                  : null;
              return (
                <div
                  key={sol.id}
                  className={`rounded-lg bg-slate-900/60 p-2 ${
                    selected
                      ? compareSlot === "A"
                        ? "ring-2 ring-cyan-400"
                        : "ring-2 ring-amber-400"
                      : active
                        ? "ring-2 ring-amber-300"
                        : ""
                  }`}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <button
                      type="button"
                      onClick={() => toggleCompare(sol.id)}
                      aria-pressed={selected}
                      className={`rounded px-1.5 py-0.5 font-bold ${
                        selected
                          ? compareSlot === "A"
                            ? "bg-cyan-500 text-slate-950"
                            : "bg-amber-400 text-slate-950"
                          : "bg-slate-700 text-slate-200"
                      }`}
                    >
                      {compareSlot ?? `#${i + 1}`}
                    </button>
                    {profilePath ? (
                      <Link
                        to={profilePath}
                        className="text-slate-300 hover:underline"
                      >
                        {authorName}
                      </Link>
                    ) : (
                      <span className="text-slate-300">匿名</span>
                    )}
                    <span>{sol.move_count} 步</span>
                    {popularIds.has(sol.id) && (
                      <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-violet-200">
                        主流
                      </span>
                    )}
                    {sol.from_completer && (
                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-300">
                        真实完攀者
                      </span>
                    )}
                    <button
                      onClick={() =>
                        onPlay(
                          label,
                          sol.moves,
                          sol.author?.avatar_url ?? sol.author_avatar_url,
                        )
                      }
                      className="ml-auto rounded bg-sky-500 px-2 py-0.5 text-[11px] font-bold text-slate-950"
                    >
                      {active ? "▶ 重新回放" : "▶ 回放"}
                    </button>
                  </div>
                  <SolutionScoreChips sol={sol} />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {sol.moves.map((step, j) => {
                      const vsBaseline =
                        baseline &&
                        sol.id !== baseline.id &&
                        stepUniqueAgainstBaseline(step, baseline.moves);
                      return (
                        <span
                          key={j}
                          className={`rounded px-1 py-0.5 text-[10px] font-medium text-slate-900 ${
                            vsBaseline ? "ring-2 ring-white/70" : ""
                          }`}
                          style={{
                            background: stepChipColor(step),
                            opacity:
                              baseline && sol.id !== baseline.id && !vsBaseline
                                ? 0.4
                                : 1,
                          }}
                          title={
                            vsBaseline
                              ? `相对主流不同 · ${stepLabel(step)}`
                              : stepLabel(step)
                          }
                        >
                          {isBrainChord(step)
                            ? `同时×${stepMoves(step).length}`
                            : stepLabel(step)}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <button
          onClick={onReplayMine}
          className="flex-1 rounded-lg bg-slate-800 px-4 py-2 text-sm text-slate-200"
        >
          回到我的解法
        </button>
        <Link
          to="/brain"
          className="flex-1 rounded-lg bg-sky-500 px-4 py-2 text-center text-sm font-bold text-slate-950"
        >
          下一题
        </Link>
      </div>
    </div>
  );
}
