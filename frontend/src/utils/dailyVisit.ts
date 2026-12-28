/** 当日首次打开 App 的到访引导（本地日期，与打卡「今日」一致用浏览器时区）。 */

const DAILY_VISIT_DATE_KEY = "icw_daily_visit_date";
const CONFIRMED_GYM_KEY = "icw_daily_visit_confirmed_gym";
const UPLOAD_NUDGE_GYM_KEY = "icw_daily_visit_upload_nudge";
const MAP_HINT_KEY = "icw_daily_visit_map_hint";

export interface DailyVisitMapHint {
  gymName: string;
  distanceLabel: string;
}

function todayLocalKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isFirstAppOpenToday(): boolean {
  try {
    return localStorage.getItem(DAILY_VISIT_DATE_KEY) !== todayLocalKey();
  } catch {
    return true;
  }
}

export function markDailyVisitHandled(): void {
  try {
    localStorage.setItem(DAILY_VISIT_DATE_KEY, todayLocalKey());
  } catch {
    /* 隐私模式等 */
  }
}

export function setDailyVisitConfirmedGym(gymId: string): void {
  try {
    sessionStorage.setItem(CONFIRMED_GYM_KEY, gymId);
    sessionStorage.setItem(UPLOAD_NUDGE_GYM_KEY, gymId);
  } catch {
    /* ignore */
  }
}

export function readDailyVisitConfirmedGym(): string | null {
  try {
    const id = sessionStorage.getItem(CONFIRMED_GYM_KEY)?.trim();
    return id || null;
  } catch {
    return null;
  }
}

export function readDailyVisitUploadNudgeGymId(): string | null {
  try {
    const id = sessionStorage.getItem(UPLOAD_NUDGE_GYM_KEY)?.trim();
    return id || null;
  } catch {
    return null;
  }
}

export function clearDailyVisitUploadNudge(): void {
  try {
    sessionStorage.removeItem(UPLOAD_NUDGE_GYM_KEY);
  } catch {
    /* ignore */
  }
}

export function setDailyVisitMapHint(hint: DailyVisitMapHint): void {
  try {
    sessionStorage.setItem(MAP_HINT_KEY, JSON.stringify(hint));
  } catch {
    /* ignore */
  }
}

export function readDailyVisitMapHint(): DailyVisitMapHint | null {
  try {
    const raw = sessionStorage.getItem(MAP_HINT_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== "object") return null;
    const gymName = "gymName" in o && typeof (o as DailyVisitMapHint).gymName === "string"
      ? (o as DailyVisitMapHint).gymName
      : "";
    const distanceLabel =
      "distanceLabel" in o && typeof (o as DailyVisitMapHint).distanceLabel === "string"
        ? (o as DailyVisitMapHint).distanceLabel
        : "";
    if (!gymName.trim()) return null;
    return { gymName: gymName.trim(), distanceLabel: distanceLabel.trim() };
  } catch {
    return null;
  }
}

export function clearDailyVisitMapHint(): void {
  try {
    sessionStorage.removeItem(MAP_HINT_KEY);
  } catch {
    /* ignore */
  }
}
