import clsx from "clsx";
import { DIFFICULTIES, type Difficulty } from "../types";

interface Props {
  value: Difficulty[];
  onChange: (next: Difficulty[]) => void;
  multiple?: boolean;
  size?: "sm" | "md";
}

export function DifficultyChips({ value, onChange, multiple = true, size = "md" }: Props) {
  const toggle = (d: Difficulty) => {
    if (multiple) {
      const has = value.includes(d);
      onChange(has ? value.filter((x) => x !== d) : [...value, d]);
    } else {
      onChange(value[0] === d ? [] : [d]);
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      {DIFFICULTIES.map((d) => {
        const active = value.includes(d);
        return (
          <button
            key={d}
            type="button"
            onClick={() => toggle(d)}
            className={clsx(
              "chip select-none",
              active && "chip-active",
              size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-3 py-1.5 text-sm"
            )}
            aria-pressed={active}
          >
            {d}
          </button>
        );
      })}
    </div>
  );
}
