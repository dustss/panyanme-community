import clsx from "clsx";
import { HOLDS_COLOR_HEX, HOLDS_COLOR_LABELS, type HoldsColor } from "../types";

const SIZE_STYLES = {
  sm: {
    wrap: "gap-1 text-[11px] text-ink-500",
    dot: "h-3.5 w-3.5 ring-1 ring-ink-200/80",
  },
  md: {
    wrap: "gap-1.5 text-xs text-ink-600",
    dot: "h-3 w-3 border border-ink-200",
  },
} as const;

export function ColorBadge({
  color,
  withLabel = true,
  size = "md",
}: {
  color: HoldsColor;
  withLabel?: boolean;
  size?: keyof typeof SIZE_STYLES;
}) {
  const hex = HOLDS_COLOR_HEX[color];
  const label = HOLDS_COLOR_LABELS[color];
  const styles = SIZE_STYLES[size];

  return (
    <span className={clsx("inline-flex items-center", styles.wrap)}>
      <span
        className={clsx("shrink-0 rounded-full", styles.dot)}
        style={{ backgroundColor: hex }}
        aria-label={`岩点颜色: ${label}`}
      />
      {withLabel && <span>{label}</span>}
    </span>
  );
}
