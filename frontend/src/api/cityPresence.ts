import { api } from "./client";
import type { UserBrief } from "../types";

export interface CityPresenceOut {
  city: string;
  visible_days: number;
}

export interface CityActiveUsersResponse {
  city: string;
  visible_days: number;
  total: number;
  items: UserBrief[];
  viewer_city: string | null;
}

export async function reportCityPresence(city: string): Promise<CityPresenceOut> {
  const r = await api.post<CityPresenceOut>("/me/city-presence", { city });
  return r.data;
}

export async function listCityActiveUsers(
  city: string,
  limit = 48
): Promise<CityActiveUsersResponse> {
  const r = await api.get<CityActiveUsersResponse>(
    `/cities/${encodeURIComponent(city)}/active-users`,
    { params: { limit } }
  );
  return r.data;
}
