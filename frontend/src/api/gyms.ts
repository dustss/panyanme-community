import { api } from "./client";
import type { GymMapPin, GymOut, XpAwardOut } from "../types";

export interface MapBounds {
  swLat: number;
  swLon: number;
  neLat: number;
  neLon: number;
}

export async function listCities(): Promise<string[]> {
  const r = await api.get<string[]>("/gyms/cities");
  return r.data;
}

export async function listAllGymMapPins(): Promise<GymMapPin[]> {
  const r = await api.get<GymMapPin[]>("/gyms/map/pins");
  return r.data;
}

export async function listGymsInMapBounds(
  bounds: MapBounds,
  limit = 300
): Promise<GymMapPin[]> {
  const r = await api.get<GymMapPin[]>("/gyms/map", {
    params: {
      sw_lat: bounds.swLat,
      sw_lon: bounds.swLon,
      ne_lat: bounds.neLat,
      ne_lon: bounds.neLon,
      limit,
    },
  });
  return r.data;
}

export async function listGyms(
  city?: string,
  opts?: {
    created_by_me?: boolean;
    managed_by_me?: boolean;
    sort?: "latest" | "heat";
  }
): Promise<GymOut[]> {
  const params: Record<string, string | boolean> = {};
  if (city) params.city = city;
  if (opts?.created_by_me) params.created_by_me = true;
  if (opts?.managed_by_me) params.managed_by_me = true;
  if (opts?.sort) params.sort = opts.sort;
  const r = await api.get<GymOut[]>("/gyms", { params });
  return r.data;
}

export async function getGym(id: string): Promise<GymOut> {
  const r = await api.get<GymOut>(`/gyms/${id}`);
  return r.data;
}

export interface GymInput {
  name: string;
  city: string;
  description?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  route_reset_cycle_days: 15 | 30 | 45 | 60 | 90;
}

export async function createGym(input: GymInput): Promise<GymOut> {
  const r = await api.post<GymOut>("/gyms", input);
  return r.data;
}

export async function updateGym(id: string, input: Partial<GymInput>): Promise<GymOut> {
  const r = await api.patch<GymOut>(`/gyms/${id}`, input);
  return r.data;
}

export async function deleteGym(id: string): Promise<void> {
  await api.delete(`/gyms/${id}`);
}

export async function addGymAdmin(gymId: string, userId: string): Promise<GymOut> {
  const r = await api.post<GymOut>(`/gyms/${gymId}/admins`, { user_id: userId });
  return r.data;
}

export async function removeGymAdmin(gymId: string, userId: string): Promise<GymOut> {
  const r = await api.delete<GymOut>(`/gyms/${gymId}/admins/${userId}`);
  return r.data;
}

export interface GymFollowActionOut {
  following: boolean;
  follower_count: number;
  xp_award?: XpAwardOut | null;
}

export async function followGym(gymId: string): Promise<GymFollowActionOut> {
  const r = await api.post<GymFollowActionOut>(`/gyms/${gymId}/follow`);
  return r.data;
}

export async function unfollowGym(gymId: string): Promise<GymFollowActionOut> {
  const r = await api.delete<GymFollowActionOut>(`/gyms/${gymId}/follow`);
  return r.data;
}
