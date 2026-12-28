import clsx from "clsx";
import {
  HOLDS_COLORS,
  HOLDS_COLOR_HEX,
  HOLDS_COLOR_LABELS,
  type HoldsColor,
} from "../types";

const COLORS_PER_ROW = 6;

interface Props {
  value: HoldsColor | null;
  onChange: (next: HoldsColor | null) => void;
  chipClassName?: string;
}

function ColorButton({
  color,
  active,
  onClick,
  chipClassName,
}: {
  color: HoldsColor;
  active: boolean;
  onClick: () => void;
  chipClassName?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        chipClassName ?? "chip px-2.5 py-1",
        "flex w-full min-w-0 items-center justify-center",
        active && "chip-active",
      )}
      aria-pressed={active}
      aria-label={HOLDS_COLOR_LABELS[color]}
      title={HOLDS_COLOR_LABELS[color]}
    >
      <span
        className={clsx(
          "h-3.5 w-3.5 shrink-0 rounded-full border",
          active ? "border-white/40" : "border-ink-200",
          color === "white" && !active && "shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]",
        )}
        style={{ backgroundColor: HOLDS_COLOR_HEX[color] }}
      />
    </button>
  );
}

export function HoldsColorFilterChips({ value, onChange, chipClassName }: Props) {
  const rows = [
    HOLDS_COLORS.slice(0, COLORS_PER_ROW),
    HOLDS_COLORS.slice(COLORS_PER_ROW),
  ];

  return (
    <div className="flex w-full flex-col gap-[clamp(0.375rem,1.5vw,0.625rem)]">
      {rows.map((row, rowIndex) => (
        <div
          key={rowIndex}
          className="grid w-full grid-cols-6 gap-[clamp(0.25rem,1.2vw,0.625rem)]"
        >
          {row.map((c) => (
            <ColorButton
              key={c}
              color={c}
              active={value === c}
              onClick={() => onChange(value === c ? null : c)}
              chipClassName={chipClassName}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
