import { isLocationDisabled } from "./locationPolicy";

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export function parseGymCoordinates(
  latitude: string | null | undefined,
  longitude: string | null | undefined
): Coordinates | null {
  if (latitude == null || longitude == null) return null;
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { latitude: lat, longitude: lon };
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** 两点球面距离（米） */
export function distanceM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  return (
    distanceKm(
      { latitude: lat1, longitude: lon1 },
      { latitude: lat2, longitude: lon2 }
    ) * 1000
  );
}

export function distanceKm(a: Coordinates, b: Coordinates): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(h));
}

export function formatDistance(km: number): string {
  if (!Number.isFinite(km)) return "";
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m`;
  return `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

/** 本地缓存的用户位置有效期（3 小时） */
export const USER_POSITION_MAX_AGE_MS = 3 * 60 * 60 * 1000;

const USER_POSITION_CACHE_KEY_V1 = "icw_user_position_v1";
const USER_POSITION_CACHE_KEY = "icw_user_position_v2";

export type ApiCoordType = "wgs84" | "bd09ll";

export interface UserPositionForApi extends Coordinates {
  coordType: ApiCoordType;
}

type CachedUserPosition = Coordinates & {
  cachedAt: number;
  bd09Latitude?: number;
  bd09Longitude?: number;
};

function readCachedUserPositionRaw(): CachedUserPosition | null {
  if (isLocationDisabled()) return null;
  try {
    const raw =
      localStorage.getItem(USER_POSITION_CACHE_KEY) ??
      localStorage.getItem(USER_POSITION_CACHE_KEY_V1);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedUserPosition;
    const { latitude, longitude, cachedAt } = parsed;
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      !Number.isFinite(cachedAt)
    ) {
      return null;
    }
    if (Date.now() - cachedAt > USER_POSITION_MAX_AGE_MS) {
      localStorage.removeItem(USER_POSITION_CACHE_KEY);
      localStorage.removeItem(USER_POSITION_CACHE_KEY_V1);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function readCachedUserPosition(): Coordinates | null {
  const parsed = readCachedUserPositionRaw();
  if (!parsed) return null;
  return { latitude: parsed.latitude, longitude: parsed.longitude };
}

function writeCachedUserPositionEntry(entry: CachedUserPosition): void {
  if (isLocationDisabled()) return;
  try {
    localStorage.setItem(USER_POSITION_CACHE_KEY, JSON.stringify(entry));
    localStorage.removeItem(USER_POSITION_CACHE_KEY_V1);
  } catch {
    /* 隐私模式等 */
  }
}

export function writeCachedUserPosition(pos: Coordinates): void {
  const existing = readCachedUserPositionRaw();
  writeCachedUserPositionEntry({
    ...pos,
    cachedAt: Date.now(),
    bd09Latitude: existing?.bd09Latitude,
    bd09Longitude: existing?.bd09Longitude,
  });
}

export function writeCachedUserPositionBd09(pos: Coordinates): void {
  const existing = readCachedUserPositionRaw();
  writeCachedUserPositionEntry({
    latitude: existing?.latitude ?? pos.latitude,
    longitude: existing?.longitude ?? pos.longitude,
    cachedAt: Date.now(),
    bd09Latitude: pos.latitude,
    bd09Longitude: pos.longitude,
  });
}

export function readCachedUserPositionForApi(): UserPositionForApi | null {
  const parsed = readCachedUserPositionRaw();
  if (!parsed) return null;
  const { bd09Latitude, bd09Longitude } = parsed;
  if (
    Number.isFinite(bd09Latitude) &&
    Number.isFinite(bd09Longitude) &&
    bd09Latitude != null &&
    bd09Longitude != null
  ) {
    return {
      latitude: bd09Latitude,
      longitude: bd09Longitude,
      coordType: "bd09ll",
    };
  }
  return {
    latitude: parsed.latitude,
    longitude: parsed.longitude,
    coordType: "wgs84",
  };
}

export function clearCachedUserPosition(): void {
  try {
    localStorage.removeItem(USER_POSITION_CACHE_KEY);
    localStorage.removeItem(USER_POSITION_CACHE_KEY_V1);
  } catch {
    /* */
  }
}

export interface RequestUserPositionOptions {
  /** Explicit map entry, location, navigation, check-in or nearest-sort actions may opt in. */
  userInitiated?: boolean;
  /** 忽略本地缓存，强制重新定位 */
  force?: boolean;
  enableHighAccuracy?: boolean;
}

export interface RequestUserPositionForApiOptions extends RequestUserPositionOptions {
  /** 百度地图 AK；提供时尝试 WGS84→BD09 并缓存，供 API 传 coord_type=bd09ll */
  baiduAk?: string | null;
}

/** 获取用于服务端距离/算路的坐标（优先 BD09，减少 geoconv 配额）。 */
export async function requestUserPositionForApi(
  options: RequestUserPositionForApiOptions = {}
): Promise<UserPositionForApi> {
  const { baiduAk = null, ...positionOpts } = options;
  const wgs = await requestUserPosition(positionOpts);
  if (baiduAk?.trim()) {
    const { wgs84ToBd09ll } = await import("./baiduCoordConvert");
    const bd09 = await wgs84ToBd09ll(baiduAk, wgs.latitude, wgs.longitude);
    if (bd09) {
      writeCachedUserPositionBd09(bd09);
      return { ...bd09, coordType: "bd09ll" };
    }
  }
  return { ...wgs, coordType: "wgs84" };
}

export async function ensureCachedUserPositionForApi(
  baiduAk?: string | null
): Promise<UserPositionForApi | null> {
  const cached = readCachedUserPositionForApi();
  if (cached?.coordType === "bd09ll") return cached;
  if (!readCachedUserPosition()) return null;
  if (!baiduAk?.trim()) return cached;
  const { wgs84ToBd09ll } = await import("./baiduCoordConvert");
  const wgs = readCachedUserPosition();
  if (!wgs) return null;
  const bd09 = await wgs84ToBd09ll(baiduAk, wgs.latitude, wgs.longitude);
  if (!bd09) return cached;
  writeCachedUserPositionBd09(bd09);
  return { ...bd09, coordType: "bd09ll" };
}

export function requestUserPosition(
  options: RequestUserPositionOptions = {}
): Promise<Coordinates> {
  if (options.userInitiated !== true) {
    return Promise.reject(new Error("请点击定位按钮获取位置"));
  }
  if (isLocationDisabled()) {
    return Promise.reject(new Error("桌游小程序不使用定位"));
  }
  const { force = false, enableHighAccuracy = true } = options;
  if (!force) {
    const cached = readCachedUserPosition();
    if (cached) return Promise.resolve(cached);
  }

  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("当前浏览器不支持定位"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: Coordinates = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
        };
        writeCachedUserPosition(coords);
        resolve(coords);
      },
      (err) => {
        const msg =
          err.code === err.PERMISSION_DENIED
            ? "定位权限未开启，请在系统或浏览器设置中允许定位后重试"
            : err.code === err.TIMEOUT
              ? "定位超时，请重试"
              : "无法获取当前位置";
        reject(new Error(msg));
      },
      {
        enableHighAccuracy,
        timeout: 15000,
        maximumAge: force ? 0 : USER_POSITION_MAX_AGE_MS,
      }
    );
  });
}
