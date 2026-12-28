import { planDateOffset } from "../components/climbingPlanConstants";

function storageKey(gymId: string): string {
  return `im-here-done:${gymId}`;
}

/** 记录今日已通过「我在这儿」完成打卡（同会话内刷新后仍展示已点状态）。 */
export function markImHereDone(gymId: string): void {
  try {
    sessionStorage.setItem(storageKey(gymId), planDateOffset(0));
  } catch {
    /* private mode / quota */
  }
}

export function isImHereDone(gymId: string): boolean {
  try {
    return sessionStorage.getItem(storageKey(gymId)) === planDateOffset(0);
  } catch {
    return false;
  }
}
