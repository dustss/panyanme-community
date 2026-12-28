import type { NearbyGymsResponse } from "../types";
import { distanceM } from "./geo";

/** 与后端 RATELIMIT_NEARBY_DRIVING（默认 1/10second）对齐的客户端冷却 */
export const NEARBY_DRIVING_COOLDOWN_MS = 10_000;

/** GPS 小范围抖动时复用上次算路；地名搜索不受此半径限制（见 locationSource） */
export const NEARBY_DRIVING_REUSE_RADIUS_M = 500;

const COOLDOWN_KEY = "nearbyDriving.lastRequestAt";
const RESULT_CACHE_KEY = "nearbyDriving.resultCache";

export type NearbyDrivingCoordType = "wgs84" | "bd09ll";
export type NearbyDrivingLocationSource = "gps" | "manual";

export interface NearbyDrivingCacheEntry {
  lat: number;
  lon: number;
  coordType: NearbyDrivingCoordType;
  locationSource: NearbyDrivingLocationSource;
  keyword: string;
  label: string;
  data: NearbyGymsResponse;
  fetchedAt: number;
}

function readCacheEntry(): NearbyDrivingCacheEntry | null {
  try {
    const raw = sessionStorage.getItem(RESULT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NearbyDrivingCacheEntry>;
    const source =
      parsed.locationSource === "manual" || parsed.locationSource === "gps"
        ? parsed.locationSource
        : "gps";
    if (
      typeof parsed.lat !== "number" ||
      typeof parsed.lon !== "number" ||
      (parsed.coordType !== "wgs84" && parsed.coordType !== "bd09ll") ||
      typeof parsed.fetchedAt !== "number" ||
      !parsed.data ||
      !Array.isArray(parsed.data.items)
    ) {
      return null;
    }
    return {
      lat: parsed.lat,
      lon: parsed.lon,
      coordType: parsed.coordType,
      locationSource: source,
      keyword: typeof parsed.keyword === "string" ? parsed.keyword : "",
      label: typeof parsed.label === "string" ? parsed.label : "",
      data: parsed.data,
      fetchedAt: parsed.fetchedAt,
    };
  } catch {
    return null;
  }
}

function offsetFromCacheAnchorM(
  entry: NearbyDrivingCacheEntry,
  lat: number,
  lon: number,
  coordType: NearbyDrivingCoordType
): number {
  if (entry.coordType !== coordType) {
    return distanceM(entry.lat, entry.lon, lat, lon);
  }
  return distanceM(entry.lat, entry.lon, lat, lon);
}

export function recordNearbyDrivingRequest(at = Date.now()): void {
  try {
    sessionStorage.setItem(COOLDOWN_KEY, String(at));
  } catch {
    /* ignore */
  }
}

export function getNearbyDrivingCooldownRemainingMs(): number {
  try {
    const raw = sessionStorage.getItem(COOLDOWN_KEY);
    if (!raw) return 0;
    const last = Number(raw);
    if (!Number.isFinite(last)) return 0;
    return Math.max(0, NEARBY_DRIVING_COOLDOWN_MS - (Date.now() - last));
  } catch {
    return 0;
  }
}

export function alignNearbyDrivingCooldownFromRetryAfter(retryAfterSeconds: number): void {
  const sec = Math.max(0, Math.ceil(retryAfterSeconds));
  const remainingMs = Math.min(NEARBY_DRIVING_COOLDOWN_MS, sec * 1000);
  const lastAt = Date.now() - (NEARBY_DRIVING_COOLDOWN_MS - remainingMs);
  recordNearbyDrivingRequest(lastAt);
}

export function secondsUntilNearbyDrivingReady(): number {
  return Math.ceil(getNearbyDrivingCooldownRemainingMs() / 1000);
}

export function writeNearbyDrivingCache(
  lat: number,
  lon: number,
  coordType: NearbyDrivingCoordType,
  data: NearbyGymsResponse,
  meta?: {
    keyword?: string;
    label?: string;
    locationSource?: NearbyDrivingLocationSource;
  }
): void {
  const fetchedAt = Date.now();
  const entry: NearbyDrivingCacheEntry = {
    lat,
    lon,
    coordType,
    locationSource: meta?.locationSource ?? "gps",
    keyword: meta?.keyword ?? "",
    label: meta?.label ?? "",
    data,
    fetchedAt,
  };
  try {
    sessionStorage.setItem(RESULT_CACHE_KEY, JSON.stringify(entry));
    recordNearbyDrivingRequest(fetchedAt);
  } catch {
    /* ignore */
  }
}

export interface NearbyDrivingCacheReadOpts {
  locationSource: NearbyDrivingLocationSource;
  keyword?: string;
  /** 地名搜索、切换城市等：跳过客户端缓存 */
  forceRecalculate?: boolean;
}

/**
 * 客户端复用：GPS 小范围抖动复用；地名搜索仅在同一关键词/坐标锚点时复用。
 */
export function tryReadNearbyDrivingCache(
  lat: number,
  lon: number,
  coordType: NearbyDrivingCoordType,
  opts: NearbyDrivingCacheReadOpts
): NearbyGymsResponse | null {
  if (opts.forceRecalculate) return null;

  const entry = readCacheEntry();
  if (!entry || entry.locationSource !== opts.locationSource) return null;

  if (opts.locationSource === "manual" && entry.keyword !== (opts.keyword ?? "")) {
    return null;
  }

  const offsetM = offsetFromCacheAnchorM(entry, lat, lon, coordType);
  if (offsetM > NEARBY_DRIVING_REUSE_RADIUS_M) return null;
  return entry.data;
}

export function readNearbyDrivingCacheFallback(): NearbyGymsResponse | null {
  return readCacheEntry()?.data ?? null;
}

/** 仅当锚点与当前 place 一致时用于首屏恢复 */
export function readNearbyDrivingCacheEntryForPlace(
  lat: number,
  lon: number,
  coordType: NearbyDrivingCoordType,
  keyword: string,
  locationSource: NearbyDrivingLocationSource
): NearbyDrivingCacheEntry | null {
  const entry = readCacheEntry();
  if (!entry) return null;
  if (entry.coordType !== coordType) return null;
  if (entry.locationSource !== locationSource) return null;
  if (locationSource === "manual" && entry.keyword !== keyword) return null;
  const offsetM = offsetFromCacheAnchorM(entry, lat, lon, coordType);
  if (offsetM > NEARBY_DRIVING_REUSE_RADIUS_M) return null;
  return entry;
}

export function shouldBlockDrivingRouteRefresh(
  lat: number,
  lon: number,
  coordType: NearbyDrivingCoordType,
  locationSource: NearbyDrivingLocationSource
): boolean {
  if (getNearbyDrivingCooldownRemainingMs() <= 0) return false;
  if (locationSource === "manual") return false;

  const entry = readCacheEntry();
  if (!entry || entry.locationSource !== "gps") return true;
  const offsetM = offsetFromCacheAnchorM(entry, lat, lon, coordType);
  return offsetM > NEARBY_DRIVING_REUSE_RADIUS_M;
}
