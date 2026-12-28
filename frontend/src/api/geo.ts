import { api } from "./client";

export interface DefaultCityOut {
  city: string | null;
  estimated_city: string | null;
  country_code: string | null;
  latitude: number | null;
  longitude: number | null;
  matched_by: "exact_city" | "nearest_coordinates" | "none" | string;
  geo_source: string;
}

export async function getDefaultCityByIp(): Promise<DefaultCityOut> {
  const r = await api.get<DefaultCityOut>("/geo/default-city");
  return r.data;
}
