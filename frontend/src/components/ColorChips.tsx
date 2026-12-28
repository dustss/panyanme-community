import clsx from "clsx";
import {
  HOLDS_COLORS,
  HOLDS_COLOR_HEX,
  HOLDS_COLOR_LABELS,
  type HoldsColor,
} from "../types";

interface Props {
  value: HoldsColor | null;
  onChange: (next: HoldsColor | null) => void;
}

export function ColorChips({ value, onChange }: Props) {
  return (
    <div className="flex flex-wrap gap-2">
      {HOLDS_COLORS.map((c) => {
        const active = value === c;
        return (
          <button
            key={c}
            type="button"
            onClick={() => onChange(active ? null : c)}
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition",
              active
                ? "border-ink-900 bg-ink-900 text-white"
                : "border-ink-300 bg-white text-ink-700 hover:border-ink-900"
            )}
            aria-pressed={active}
          >
            <span
              className="h-3 w-3 rounded-full border border-ink-200"
              style={{ backgroundColor: HOLDS_COLOR_HEX[c] }}
            />
            {HOLDS_COLOR_LABELS[c]}
          </button>
        );
      })}
    </div>
  );
}
