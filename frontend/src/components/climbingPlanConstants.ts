import type { PlanTimeSlot, PlanVisibility } from "../types";

export const PLAN_TIME_SLOTS: { value: PlanTimeSlot; label: string }[] = [
  { value: "slot_1300_1530", label: "13:00–15:30 到馆" },
  { value: "slot_1531_1800", label: "15:31–18:00 到馆" },
  { value: "slot_1801_plus", label: "18:01 后到馆" },
];

export const VISIBILITY_OPTIONS: {
  value: PlanVisibility;
  label: string;
  hint: string;
}[] = [
  { value: "public", label: "公开", hint: "岩馆页可见" },
  { value: "followers", label: "仅关注者", hint: "关注你的人可见" },
  { value: "link_only", label: "仅链接", hint: "仅分享链接可访问" },
];

export const WEEKDAYS = [
  { value: 0, label: "周一" },
  { value: 1, label: "周二" },
  { value: 2, label: "周三" },
  { value: 3, label: "周四" },
  { value: 4, label: "周五" },
  { value: 5, label: "周六" },
  { value: 6, label: "周日" },
];

export function planDateOffset(days: number): string {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  const base = new Date(`${today}T12:00:00+08:00`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
}

export function maxPlanDateOffset(days: number): string {
  return planDateOffset(days);
}

export const DATE_SHORTCUTS = [
  { label: "今天", offset: 0 },
  { label: "明天", offset: 1 },
  { label: "后天", offset: 2 },
] as const;
