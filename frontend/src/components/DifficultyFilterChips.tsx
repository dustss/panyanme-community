import clsx from "clsx";
import type { Difficulty } from "../types";
import {
  isRouteDifficultyGroupActive,
  ROUTE_DIFFICULTY_FILTER_GROUPS,
  selectRouteDifficultyGroup,
} from "../utils/difficultyFilterGroups";

interface Props {
  value: Difficulty[];
  onChange: (next: Difficulty[]) => void;
  chipClassName?: string;
}

export function DifficultyFilterChips({ value, onChange, chipClassName }: Props) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {ROUTE_DIFFICULTY_FILTER_GROUPS.map((group) => {
        const active = isRouteDifficultyGroupActive(value, group.values);
        return (
          <button
            key={group.label}
            type="button"
            onClick={() => onChange(selectRouteDifficultyGroup(value, group.values))}
            className={clsx(chipClassName ?? "chip px-2.5 py-1 text-[11px]", active && "chip-active")}
            aria-pressed={active}
          >
            {group.label}
          </button>
        );
      })}
    </div>
  );
}
