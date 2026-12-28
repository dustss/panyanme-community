import { api, type ApiError } from "./client";
import type {
  CheckInOut,
  CheckInStatusOut,
  GymCheckInStatsOut,
  ImHereOut,
  NearbyGymsResponse,
  UserGymVisitsOut,
} from "../types";
import {
  alignNearbyDrivingCooldownFromRetryAfter,
  readNearbyDrivingCacheFallback,
  tryReadNearbyDrivingCache,
  writeNearbyDrivingCache,
  type NearbyDrivingCoordType,
  type NearbyDrivingLocationSource,
} from "../utils/nearbyDrivingCooldown";

const NEARBY_DRIVING_RETRY_FALLBACK_SEC = 10;

/** 合并同参数的并发 nearby-gyms 请求，避免 Strict Mode / 重复 effect 触发两次算路限流 */
const inflightNearbyGyms = new Map<string, Promise<NearbyGymsResponse>>();

function nearbyGymsInflightKey(
  latitude: number,
  longitude: number,
  sort: "driving" | "distance",
  coordType: NearbyDrivingCoordType,
  locationSource: NearbyDrivingLocationSource,
  forceRecalculate: boolean,
  maxDrivingDurationS?: number,
  radiusM?: number
): string {
  return JSON.stringify({
    latitude,
    longitude,
    sort,
    coordType,
    locationSource,
    forceRecalculate,
    maxDrivingDurationS: maxDrivingDurationS ?? null,
    radiusM: radiusM ?? null,
  });
}

function nearbyRetrySec(err: ApiError): number {
  return err.retryAfterSec ?? NEARBY_DRIVING_RETRY_FALLBACK_SEC;
}

function stripRateLimitMeta(data: NearbyGymsResponse): NearbyGymsResponse {
  const { rateLimitRetrySec: _ignored, ...rest } = data;
  return rest;
}

export async function getGymCheckInStats(gymId: string): Promise<GymCheckInStatsOut> {
  const r = await api.get<GymCheckInStatsOut>(`/gyms/${gymId}/check-in-stats`);
  return r.data;
}

export async function checkInAtGym(
  gymId: string,
  latitude?: number,
  longitude?: number,
  coordType?: NearbyDrivingCoordType
): Promise<CheckInOut> {
  const body: Record<string, number | string> = {};
  if (latitude != null && longitude != null) {
    body.latitude = latitude;
    body.longitude = longitude;
    body.coord_type = coordType ?? "wgs84";
  }
  const r = await api.post<CheckInOut>(`/gyms/${gymId}/check-in`, body);
  return r.data;
}

export async function imHereAtGym(
  gymId: string,
  latitude: number,
  longitude: number,
  coordType?: NearbyDrivingCoordType
): Promise<ImHereOut> {
  const r = await api.post<ImHereOut>(`/gyms/${gymId}/im-here`, {
    latitude,
    longitude,
    coord_type: coordType ?? "wgs84",
  });
  return r.data;
}

export async function getCheckInStatus(
  gymId: string,
  latitude?: number,
  longitude?: number,
  coordType?: NearbyDrivingCoordType
): Promise<CheckInStatusOut> {
  const params: Record<string, number | string> = { gym_id: gymId };
  if (latitude != null && longitude != null) {
    params.latitude = latitude;
    params.longitude = longitude;
    params.coord_type = coordType ?? "wgs84";
  }
  const r = await api.get<CheckInStatusOut>("/me/check-in-status", { params });
  return r.data;
}

async function fetchNearbyGymsFromApi(
  latitude: number,
  longitude: number,
  opts: {
    sort: "driving" | "distance";
    radiusM?: number;
    maxDrivingDurationS?: number;
    coordType: NearbyDrivingCoordType;
    placeLabel?: { keyword?: string; label?: string };
    locationSource: NearbyDrivingLocationSource;
    forceRecalculate: boolean;
  }
): Promise<NearbyGymsResponse> {
  const {
    sort,
    coordType,
    locationSource,
    forceRecalculate,
    maxDrivingDurationS,
    placeLabel,
    radiusM,
  } = opts;

  const params: Record<string, number | string | boolean> = {
    latitude,
    longitude,
    sort,
    coord_type: coordType,
    recalculate: forceRecalculate,
  };
  if (sort === "distance") {
    params.radius_m = radiusM ?? 500;
  } else if (maxDrivingDurationS != null) {
    params.max_driving_duration_s = maxDrivingDurationS;
  }
  try {
    const r = await api.get<NearbyGymsResponse>("/me/nearby-gyms", { params });
    if (sort === "driving") {
      writeNearbyDrivingCache(latitude, longitude, coordType, stripRateLimitMeta(r.data), {
        ...placeLabel,
        locationSource,
      });
    }
    return r.data;
  } catch (err) {
    const apiErr = err as ApiError;
    if (apiErr.status === 429 && sort === "driving") {
      const sec = nearbyRetrySec(apiErr);
      alignNearbyDrivingCooldownFromRetryAfter(sec);
      const fallback = readNearbyDrivingCacheFallback();
      if (fallback) {
        return { ...fallback, rateLimitRetrySec: sec };
      }
    }
    throw err;
  }
}

export async function listNearbyGyms(
  latitude: number,
  longitude: number,
  opts?: {
    sort?: "driving" | "distance";
    radiusM?: number;
    maxDrivingDurationS?: number;
    coordType?: NearbyDrivingCoordType;
    placeLabel?: { keyword?: string; label?: string };
    locationSource?: NearbyDrivingLocationSource;
    /** 地名搜索等：请求服务端重新算路 */
    recalculate?: boolean;
  }
): Promise<NearbyGymsResponse> {
  const sort = opts?.sort ?? "driving";
  const coordType = opts?.coordType ?? "wgs84";
  const locationSource = opts?.locationSource ?? "gps";
  const forceRecalculate = opts?.recalculate === true;

  if (sort === "driving") {
    const cached = tryReadNearbyDrivingCache(latitude, longitude, coordType, {
      locationSource,
      keyword: opts?.placeLabel?.keyword,
      forceRecalculate,
    });
    if (cached) {
      return cached;
    }
  }

  const inflightKey = nearbyGymsInflightKey(
    latitude,
    longitude,
    sort,
    coordType,
    locationSource,
    forceRecalculate,
    opts?.maxDrivingDurationS,
    opts?.radiusM
  );
  const inflight = inflightNearbyGyms.get(inflightKey);
  if (inflight) {
    return inflight;
  }

  const promise = fetchNearbyGymsFromApi(latitude, longitude, {
    sort,
    coordType,
    locationSource,
    forceRecalculate,
    maxDrivingDurationS: opts?.maxDrivingDurationS,
    placeLabel: opts?.placeLabel,
    radiusM: opts?.radiusM,
  }).finally(() => {
    if (inflightNearbyGyms.get(inflightKey) === promise) {
      inflightNearbyGyms.delete(inflightKey);
    }
  });
  inflightNearbyGyms.set(inflightKey, promise);
  return promise;
}

export async function getUserGymVisits(username: string): Promise<UserGymVisitsOut> {
  const r = await api.get<UserGymVisitsOut>(
    `/users/${encodeURIComponent(username)}/gym-visits`
  );
  return r.data;
}
