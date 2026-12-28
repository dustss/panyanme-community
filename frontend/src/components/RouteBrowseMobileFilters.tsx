import clsx from "clsx";
import type { Difficulty, HoldsColor } from "../types";
import { DifficultyFilterChips } from "./DifficultyFilterChips";
import { HoldsColorFilterChips } from "./HoldsColorFilterChips";

type StatusOpt = "active" | "retired";
type CompletionOpt = "completed" | "not_completed";

const STATUS_OPTIONS: { value: StatusOpt; label: string }[] = [
  { value: "active", label: "可攀" },
  { value: "retired", label: "已下架" },
];

const COMPLETION_OPTIONS: { value: CompletionOpt; label: string }[] = [
  { value: "completed", label: "完攀" },
  { value: "not_completed", label: "未完成" },
];

interface Props {
  /** 隐藏城市筛选芯片（默认展示城市 + 岩馆） */
  hideCityChip?: boolean;
  cityLabel: string;
  gymLabel: string;
  cityActive: boolean;
  gymActive: boolean;
  difficulty: Difficulty[];
  holdsColor: HoldsColor | null;
  status: StatusOpt;
  completion: CompletionOpt | null;
  tried: boolean;
  showUserFilters: boolean;
  onCityClick: () => void;
  onGymClick: () => void;
  onDifficultyChange: (next: Difficulty[]) => void;
  onHoldsColorChange: (next: HoldsColor | null) => void;
  onStatusChange: (next: StatusOpt) => void;
  onCompletionChange: (next: CompletionOpt | null) => void;
  onTriedChange: (next: boolean) => void;
}

function FilterChipBtn({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition",
        active
          ? "border-ink-900 bg-ink-900 text-white"
          : "border-ink-300 bg-white text-ink-700",
      )}
    >
      {label}
    </button>
  );
}

function SegmentedToggle<T extends string>({
  options,
  value,
  onChange,
  allowClear = false,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (next: T | null) => void;
  allowClear?: boolean;
}) {
  return (
    <div className="flex overflow-hidden rounded-lg border border-ink-300">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => {
            if (allowClear && value === opt.value) {
              onChange(null);
            } else {
              onChange(opt.value);
            }
          }}
          className={clsx(
            "px-3 py-1.5 text-xs font-medium transition",
            value === opt.value
              ? "bg-ink-900 text-white"
              : "bg-white text-ink-700 hover:bg-ink-50",
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function RouteBrowseMobileFilters({
  hideCityChip = false,
  cityLabel,
  gymLabel,
  cityActive,
  gymActive,
  difficulty,
  holdsColor,
  status,
  completion,
  tried,
  showUserFilters,
  onCityClick,
  onGymClick,
  onDifficultyChange,
  onHoldsColorChange,
  onStatusChange,
  onCompletionChange,
  onTriedChange,
}: Props) {
  return (
    <div className="md:hidden space-y-2.5 rounded-2xl border border-ink-200 bg-white p-3 -mx-1 px-3">
      <div className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {!hideCityChip && (
          <FilterChipBtn label={cityLabel} active={cityActive} onClick={onCityClick} />
        )}
        <FilterChipBtn label={gymLabel} active={gymActive} onClick={onGymClick} />
      </div>

      <DifficultyFilterChips value={difficulty} onChange={onDifficultyChange} />

      <HoldsColorFilterChips value={holdsColor} onChange={onHoldsColorChange} />

      <div className="flex flex-wrap items-center gap-2">
        <SegmentedToggle
          options={STATUS_OPTIONS}
          value={status}
          onChange={(next) => {
            if (next != null) onStatusChange(next);
          }}
        />
        {showUserFilters && (
          <>
            <SegmentedToggle
              options={COMPLETION_OPTIONS}
              value={completion}
              onChange={onCompletionChange}
              allowClear
            />
            <button
              type="button"
              onClick={() => onTriedChange(!tried)}
              className={clsx(
                "rounded-lg border px-3 py-1.5 text-xs font-medium transition",
                tried
                  ? "border-rose-600 bg-rose-600 text-white"
                  : "border-ink-300 bg-white text-ink-700",
              )}
            >
              Try 已尝试
            </button>
          </>
        )}
      </div>
    </div>
  );
}
