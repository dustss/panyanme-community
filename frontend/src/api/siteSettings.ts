import { api } from "./client";

export interface PublicRuntimeSettings {
  image_guard_enabled: boolean;
}

export async function fetchPublicRuntimeSettings(): Promise<PublicRuntimeSettings> {
  const { data } = await api.get<PublicRuntimeSettings>("/public/runtime-settings");
  return data;
}
