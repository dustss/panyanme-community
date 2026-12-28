import type { GymOut } from "../types";
import type { Coordinates, UserPositionForApi } from "./geo";

function parseGymCoordinates(gym: GymOut): Coordinates | null {
  if (gym.latitude == null || gym.longitude == null) return null;
  const latitude = Number(gym.latitude);
  const longitude = Number(gym.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function distanceKm(a: Coordinates, b: Coordinates): number {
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

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km)) return "";
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

/** 与 backend/app/checkin_config.py CHECKIN_ONSITE_BONUS_DISTANCE_M 一致 */
export const GYM_ONSITE_RADIUS_M = 500;

export interface NearestGymResult {
  gym: GymOut;
  distanceKm: number;
  distanceM: number;
}

/** 按直线距离取最近一家有坐标的岩馆（坐标系与站内岩馆字段一致，用于粗排）。 */
export function findNearestGymWithDistance(
  gyms: GymOut[],
  position: UserPositionForApi
): NearestGymResult | null {
  let best: NearestGymResult | null = null;
  for (const gym of gyms) {
    const coordinates = parseGymCoordinates(gym);
    if (!coordinates) continue;
    const distanceKm = distanceKmBetween(position, coordinates);
    if (!best || distanceKm < best.distanceKm) {
      best = {
        gym,
        distanceKm,
        distanceM: distanceKm * 1000,
      };
    }
  }
  return best;
}

/** 按直线距离取最近一家有坐标的岩馆（坐标系与站内岩馆字段一致，用于粗排）。 */
export function findNearestGym(
  gyms: GymOut[],
  position: UserPositionForApi
): GymOut | null {
  return findNearestGymWithDistance(gyms, position)?.gym ?? null;
}

function distanceKmBetween(a: Coordinates, b: Coordinates): number {
  return distanceKm(a, b);
}
