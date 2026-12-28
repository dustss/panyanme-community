import { DIFFICULTIES, type Difficulty } from "../types";

/** 线路列表筛选：按难度档位展示（映射到后端多选 difficulty） */
export const ROUTE_DIFFICULTY_FILTER_GROUPS: ReadonlyArray<{
  label: string;
  values: readonly Difficulty[];
}> = [
  { label: "V0-V1", values: ["V0", "V1"] },
  { label: "V2", values: ["V2"] },
  { label: "V3", values: ["V3"] },
  { label: "V4", values: ["V4"] },
  { label: "V5", values: ["V5"] },
  { label: "V6+", values: ["V6", "V7", "V8+"] },
];

function orderedGroupDifficulties(groupValues: readonly Difficulty[]): Difficulty[] {
  return DIFFICULTIES.filter((d) => groupValues.includes(d));
}

function matchesDifficultyGroup(
  current: Difficulty[],
  groupValues: readonly Difficulty[],
): boolean {
  const selected = orderedGroupDifficulties(current);
  const group = orderedGroupDifficulties(groupValues);
  return selected.length === group.length && selected.every((d, i) => d === group[i]);
}

/** 单选某一档位/分组：选中时仅保留该组；再次点击同一组则清空。 */
export function selectRouteDifficultyGroup(
  current: Difficulty[],
  groupValues: readonly Difficulty[],
): Difficulty[] {
  if (matchesDifficultyGroup(current, groupValues)) return [];
  return orderedGroupDifficulties(groupValues);
}

export function isRouteDifficultyGroupActive(
  current: Difficulty[],
  groupValues: readonly Difficulty[],
): boolean {
  return matchesDifficultyGroup(current, groupValues);
}
