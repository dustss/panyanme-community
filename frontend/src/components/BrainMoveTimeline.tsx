import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { BrainStep, Limb } from "../types";
import { isBrainChord, isBrainTurn } from "../types";
import { stepChipColor } from "./BrainSolutionReplay";
import {
  LIMBS,
  LIMB_LABELS,
  mergeStepRange,
  reorderStep,
  splitStepAt,
  stepLabel,
  stepSequenceError,
} from "../utils/brainClimbing";

type Props = {
  moves: BrainStep[];
  disabled?: boolean;
  inspectionIndex: number | null;
  playing?: boolean;
  onChange: (moves: BrainStep[], message: string) => void;
  onInspect: (index: number | null) => void;
  onPlay?: () => void;
};

const LONG_PRESS_MS = 380;
const DRAG_MOVE_THRESHOLD_PX = 8;

type DragState = {
  fromIndex: number;
  insertAt: number;
  pointerId: number;
  originX: number;
  originY: number;
  activated: boolean;
};

function sortedUnique(indices: Iterable<number>): number[] {
  return [...new Set(indices)].sort((a, b) => a - b);
}

function isContiguous(sorted: number[]): boolean {
  if (sorted.length <= 1) return true;
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i] !== sorted[i - 1] + 1) return false;
  }
  return true;
}

export function BrainMoveTimeline({
  moves,
  disabled = false,
  inspectionIndex,
  playing = false,
  onChange,
  onInspect,
  onPlay,
}: Props) {
  const [selected, setSelected] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const dragRef = useRef<DragState | null>(null);

  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);

  useEffect(() => {
    if (moves.length === 0) {
      setSelected([]);
      onInspect(null);
      return;
    }
    setSelected((prev) => {
      const next = prev.filter((index) => index < moves.length);
      return next.length === prev.length ? prev : next;
    });
    if (inspectionIndex != null && inspectionIndex >= moves.length) onInspect(null);
  }, [inspectionIndex, moves.length, onInspect]);

  useEffect(() => {
    return () => {
      if (longPressTimer.current != null) window.clearTimeout(longPressTimer.current);
    };
  }, []);

  const selectedSorted = useMemo(() => sortedUnique(selected), [selected]);
  const selectedContiguous = isContiguous(selectedSorted);
  const selectedRange =
    selectedSorted.length > 0 && selectedContiguous
      ? { start: selectedSorted[0], end: selectedSorted[selectedSorted.length - 1] }
      : null;
  const selectedSingle =
    selectedSorted.length === 1 ? moves[selectedSorted[0]] ?? null : null;
  const canMerge =
    selectedRange != null &&
    selectedRange.end > selectedRange.start &&
    mergeStepRange(moves, selectedRange.start, selectedRange.end).ok;

  if (moves.length === 0) return null;

  const clearLongPress = () => {
    if (longPressTimer.current != null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const syncInspect = (indices: number[]) => {
    if (indices.length === 0) {
      onInspect(null);
      return;
    }
    onInspect(Math.max(...indices));
  };

  const replaceMoves = (next: BrainStep[], successMessage: string) => {
    if (disabled) return;
    const error = stepSequenceError(next);
    if (error) {
      setMessage(error);
      return;
    }
    setMessage(null);
    setSelected([]);
    onInspect(null);
    onChange(next, successMessage);
  };

  const toggleSelect = (index: number) => {
    if (disabled) return;
    setMessage(null);
    setSelected((prev) => {
      const next = prev.includes(index)
        ? prev.filter((value) => value !== index)
        : [...prev, index];
      syncInspect(next);
      return next;
    });
  };

  const mergeSelected = () => {
    if (disabled || !selectedRange || selectedRange.end <= selectedRange.start) return;
    const result = mergeStepRange(moves, selectedRange.start, selectedRange.end);
    if (!result.ok) {
      setMessage(result.reason);
      return;
    }
    replaceMoves(
      result.steps,
      `已把第 ${selectedRange.start + 1}–${selectedRange.end + 1} 拍合并为同时`,
    );
  };

  const splitSelected = () => {
    if (disabled || selectedSorted.length !== 1) return;
    const index = selectedSorted[0];
    const result = splitStepAt(moves, index);
    if (!result.ok) {
      setMessage(result.reason);
      return;
    }
    replaceMoves(result.steps, `已拆开第 ${index + 1} 拍`);
  };

  const changeSingleLimb = (limb: Limb) => {
    if (disabled || selectedSorted.length !== 1 || !selectedSingle) return;
    if (isBrainChord(selectedSingle) || isBrainTurn(selectedSingle)) return;
    const index = selectedSorted[0];
    const next = moves.map((step, i) =>
      i === index ? { ...selectedSingle, limb } : step,
    );
    replaceMoves(next, `第 ${index + 1} 拍已改用${LIMB_LABELS[limb]}`);
  };

  const deleteSelected = () => {
    if (disabled || selectedSorted.length === 0) return;
    const remove = new Set(selectedSorted);
    const next = moves.filter((_, index) => !remove.has(index));
    replaceMoves(
      next,
      selectedSorted.length === 1
        ? `已删除第 ${selectedSorted[0] + 1} 拍`
        : `已删除 ${selectedSorted.length} 拍`,
    );
  };

  const deleteOne = (index: number) => {
    if (disabled) return;
    const next = [...moves.slice(0, index), ...moves.slice(index + 1)];
    replaceMoves(next, `已删除第 ${index + 1} 拍`);
  };

  const insertIndexFromPoint = (clientX: number): number => {
    const root = listRef.current;
    if (!root) return moves.length;
    const chips = [...root.querySelectorAll<HTMLElement>("[data-step-index]")];
    if (chips.length === 0) return moves.length;
    for (let i = 0; i < chips.length; i += 1) {
      const rect = chips[i].getBoundingClientRect();
      const mid = rect.left + rect.width / 2;
      if (clientX < mid) return i;
    }
    return chips.length;
  };

  const commitDrag = (state: DragState) => {
    if (!state.activated) return;
    const result = reorderStep(moves, state.fromIndex, state.insertAt);
    if (!result.ok) {
      setMessage(result.reason);
      return;
    }
    if (result.steps === moves) return;
    const insertAt =
      state.insertAt > state.fromIndex ? state.insertAt - 1 : state.insertAt;
    replaceMoves(result.steps, `已把第 ${state.fromIndex + 1} 拍移到第 ${insertAt + 1} 位`);
  };

  const onPointerDown = (index: number, event: ReactPointerEvent<HTMLElement>) => {
    if (disabled || event.button !== 0) return;
    clearLongPress();
    suppressClick.current = false;
    const pointerId = event.pointerId;
    const originX = event.clientX;
    const originY = event.clientY;
    longPressTimer.current = window.setTimeout(() => {
      longPressTimer.current = null;
      suppressClick.current = true;
      const next: DragState = {
        fromIndex: index,
        insertAt: index,
        pointerId,
        originX,
        originY,
        activated: true,
      };
      dragRef.current = next;
      setDrag(next);
      setSelected([index]);
      onInspect(index);
      try {
        event.currentTarget.setPointerCapture(pointerId);
      } catch {
        /* ignore */
      }
    }, LONG_PRESS_MS);

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const current = dragRef.current;
      if (current?.activated) {
        moveEvent.preventDefault();
        const insertAt = insertIndexFromPoint(moveEvent.clientX);
        if (insertAt !== current.insertAt) {
          const updated = { ...current, insertAt };
          dragRef.current = updated;
          setDrag(updated);
        }
        return;
      }
      const dx = moveEvent.clientX - originX;
      const dy = moveEvent.clientY - originY;
      if (Math.hypot(dx, dy) > DRAG_MOVE_THRESHOLD_PX) {
        clearLongPress();
      }
    };

    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      clearLongPress();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      const current = dragRef.current;
      if (current?.activated && current.pointerId === pointerId) {
        commitDrag(current);
        setDrag(null);
        dragRef.current = null;
      }
    };

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const onChipClick = (index: number) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    toggleSelect(index);
  };

  return (
    <section className="mt-3 rounded-xl bg-slate-800/55 p-3 ring-1 ring-slate-700">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-slate-100">动作时间线 · {moves.length} 拍</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            点选 · 长按拖动排序 · 多选可合并为同时
          </p>
        </div>
        {onPlay && (
          <button
            type="button"
            onClick={onPlay}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-sky-500 px-3 text-xs font-bold text-slate-950"
            aria-label={playing ? "暂停回放" : "回放当前动作"}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="currentColor"
              aria-hidden
            >
              {playing ? (
                <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
              ) : (
                <path d="M8 5.14v13.72L19 12 8 5.14z" />
              )}
            </svg>
            {playing ? "暂停" : "回放"}
          </button>
        )}
      </div>

      <div
        ref={listRef}
        className="mt-3 flex gap-2 overflow-x-auto pb-1 touch-pan-x"
        style={drag?.activated ? { touchAction: "none" } : undefined}
      >
        {moves.map((step, index) => {
          const isSelected = selected.includes(index);
          const inspecting = inspectionIndex === index;
          const isDragging = drag?.activated && drag.fromIndex === index;
          const showInsertBefore =
            drag?.activated &&
            drag.insertAt === index &&
            drag.fromIndex !== index &&
            drag.insertAt !== drag.fromIndex + 1;
          const chipColor = stepChipColor(step);
          return (
            <div key={index} className="relative flex shrink-0 items-stretch gap-2">
              {showInsertBefore && (
                <div
                  aria-hidden
                  className="w-0.5 shrink-0 self-stretch rounded-full bg-amber-300"
                />
              )}
              <div
                data-step-index={index}
                role="button"
                tabIndex={disabled ? -1 : 0}
                aria-pressed={isSelected || inspecting}
                onClick={() => onChipClick(index)}
                onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onChipClick(index);
                  }
                  if (event.key === "Backspace" || event.key === "Delete") {
                    event.preventDefault();
                    deleteOne(index);
                  }
                }}
                onPointerDown={(event) => onPointerDown(index, event)}
                className={`min-w-[7rem] select-none rounded-lg p-2 text-left text-slate-950 transition ${
                  isDragging
                    ? "opacity-80 scale-[1.02] ring-2 ring-white"
                    : isSelected || inspecting
                      ? "ring-2 ring-amber-300"
                      : "ring-1 ring-black/20"
                } ${disabled ? "opacity-40 pointer-events-none" : "cursor-pointer"}`}
                style={{ background: chipColor }}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="block text-[10px] font-bold uppercase tracking-wide opacity-70">
                    第 {index + 1} 拍
                    {isBrainChord(step) ? " · 同时" : isBrainTurn(step) ? " · 转身" : ""}
                  </span>
                  <button
                    type="button"
                    aria-label={`删除第 ${index + 1} 拍`}
                    disabled={disabled}
                    onClick={(event) => {
                      event.stopPropagation();
                      deleteOne(index);
                    }}
                    onPointerDown={(event) => event.stopPropagation()}
                    className="-mr-1 -mt-1 flex h-6 w-6 items-center justify-center rounded-md text-slate-900/55 hover:bg-black/15 hover:text-slate-950 disabled:opacity-40"
                  >
                    ×
                  </button>
                </div>
                <span className="mt-1 block text-xs font-medium leading-5">{stepLabel(step)}</span>
              </div>
            </div>
          );
        })}
        {drag?.activated && drag.insertAt === moves.length && (
          <div
            aria-hidden
            className="w-0.5 shrink-0 self-stretch rounded-full bg-amber-300"
          />
        )}
      </div>

      {selectedSorted.length > 0 && (
        <div className="mt-3 border-t border-slate-700 pt-3">
          <p className="text-xs text-slate-300">
            已选 {selectedSorted.length} 拍
            {selectedRange
              ? `（第 ${selectedRange.start + 1}${
                  selectedRange.end !== selectedRange.start
                    ? `–${selectedRange.end + 1}`
                    : ""
                }）`
              : "（非连续）"}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {selectedSorted.length >= 2 && (
              <button
                type="button"
                disabled={disabled || !canMerge}
                onClick={mergeSelected}
                className="min-h-10 rounded-lg bg-sky-500 px-3 text-xs font-bold text-slate-950 disabled:opacity-40"
              >
                合并为同时
              </button>
            )}
            {selectedSingle && isBrainChord(selectedSingle) && (
              <button
                type="button"
                disabled={disabled}
                onClick={splitSelected}
                className="min-h-10 rounded-lg bg-slate-700 px-3 text-xs text-slate-100 disabled:opacity-40"
              >
                拆开这一拍
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={deleteSelected}
              className="min-h-10 rounded-lg bg-slate-900 px-3 text-xs text-rose-300 ring-1 ring-slate-700 disabled:opacity-40"
            >
              删除所选
            </button>
          </div>
          {selectedSingle &&
            !isBrainChord(selectedSingle) &&
            !isBrainTurn(selectedSingle) && (
              <div className="mt-3">
                <span className="text-[11px] text-slate-400">这一步改用：</span>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {LIMBS.map((limb) => (
                    <button
                      key={limb}
                      type="button"
                      disabled={disabled || selectedSingle.limb === limb}
                      onClick={() => changeSingleLimb(limb)}
                      className="min-h-9 rounded-lg bg-slate-900 px-3 text-xs text-slate-200 ring-1 ring-slate-700 disabled:opacity-35"
                    >
                      {LIMB_LABELS[limb]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          {selectedSorted.length >= 2 && !selectedContiguous && (
            <p className="mt-2 text-[11px] text-slate-400">合并需要选择连续的动作。</p>
          )}
        </div>
      )}

      {message && (
        <p className="mt-2 text-xs text-amber-300" role="alert">
          {message}
        </p>
      )}
    </section>
  );
}
