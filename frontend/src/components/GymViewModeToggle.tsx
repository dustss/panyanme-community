import clsx from "clsx";

export type GymViewMode = "list" | "map";

interface Props {
  mode: GymViewMode;
  onChange: (mode: GymViewMode) => void;
  /** 地图浮层上的紧凑样式 */
  floating?: boolean;
  className?: string;
}

export function GymViewModeToggle({ mode, onChange, floating = false, className }: Props) {
  return (
    <div
      className={clsx(
        "inline-flex rounded-full p-0.5 text-xs font-medium",
        floating
          ? "w-fit shrink-0 border border-ink-200/80 bg-white/85 shadow-sm backdrop-blur-sm"
          : "border border-ink-200 bg-ink-50",
        className
      )}
      role="tablist"
      aria-label="岩馆视图"
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === "list"}
        className={clsx(
          "rounded-full px-3 py-1.5 transition-colors",
          mode === "list" ? "bg-ink-900 text-white" : "text-ink-600 hover:text-ink-900"
        )}
        onClick={() => onChange("list")}
      >
        列表
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "map"}
        className={clsx(
          "rounded-full px-3 py-1.5 transition-colors",
          mode === "map" ? "bg-ink-900 text-white" : "text-ink-600 hover:text-ink-900"
        )}
        onClick={() => onChange("map")}
      >
        地图
      </button>
    </div>
  );
}
