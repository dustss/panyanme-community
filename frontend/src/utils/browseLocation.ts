/** 发现线路：记住用户上次筛选的城市与岩馆（跨会话，仅存浏览器本地） */
export const BROWSE_LAST_LOCATION_KEY = "indoorclimbing.browse.lastLocation";

export interface BrowseLastLocation {
  city: string;
  gym_id: string;
}

export function readBrowseLastLocation(): BrowseLastLocation | null {
  try {
    const raw = localStorage.getItem(BROWSE_LAST_LOCATION_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as unknown;
    if (!o || typeof o !== "object") return null;
    const city = "city" in o && typeof (o as { city: unknown }).city === "string" ? (o as { city: string }).city : "";
    const gym_id =
      "gym_id" in o && typeof (o as { gym_id: unknown }).gym_id === "string"
        ? (o as { gym_id: string }).gym_id
        : "";
    const cityTrim = city.trim();
    const gymTrim = gym_id.trim();
    if (!cityTrim && !gymTrim) return null;
    return { city: cityTrim, gym_id: gymTrim };
  } catch {
    return null;
  }
}

/** 线路页默认岩馆：仅当用户曾选过具体岩馆时返回 id */
export function readBrowseLastGymId(): string | null {
  const last = readBrowseLastLocation();
  const id = last?.gym_id?.trim();
  return id || null;
}

function browseTodayLocalKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const ROUTES_DAILY_NEAREST_KEY = "indoorclimbing.browse.routesDailyNearest";

/** 当日是否已在线路 Tab 做过「默认最近岩馆」引导（与每日到访弹窗的日期标记独立） */
export function wasRoutesDailyNearestAppliedToday(): boolean {
  try {
    return localStorage.getItem(ROUTES_DAILY_NEAREST_KEY) === browseTodayLocalKey();
  } catch {
    return true;
  }
}

export function markRoutesDailyNearestAppliedToday(): void {
  try {
    localStorage.setItem(ROUTES_DAILY_NEAREST_KEY, browseTodayLocalKey());
  } catch {
    /* 隐私模式等 */
  }
}

export function hasBrowseLastLocation(): boolean {
  return readBrowseLastLocation() != null;
}

export function saveBrowseLastLocation(loc: BrowseLastLocation): void {
  try {
    const city = loc.city.trim();
    const gym_id = loc.gym_id.trim();
    if (!city && !gym_id) {
      localStorage.removeItem(BROWSE_LAST_LOCATION_KEY);
      return;
    }
    localStorage.setItem(
      BROWSE_LAST_LOCATION_KEY,
      JSON.stringify({ city, gym_id }),
    );
  } catch {
    /* 隐私模式等 */
  }
}

/** 用户在线路页选「全部岩馆」时清除默认岩馆，保留城市（若有） */
export function clearBrowseLastGymId(): void {
  const last = readBrowseLastLocation();
  if (!last?.gym_id) return;
  saveBrowseLastLocation({ city: last.city, gym_id: "" });
}

export function clearBrowseLastLocation(): void {
  try {
    localStorage.removeItem(BROWSE_LAST_LOCATION_KEY);
  } catch {
    /* ignore */
  }
}
