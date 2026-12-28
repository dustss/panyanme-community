import { api } from "./client";
import type { UserOut } from "../types";

export async function login(username: string, password: string): Promise<UserOut> {
  const resp = await api.post<{ user: UserOut }>("/auth/login", { username, password });
  return resp.data.user;
}

export async function signup(
  username: string,
  password: string,
  nickname?: string
): Promise<UserOut> {
  const resp = await api.post<{ user: UserOut }>("/auth/signup", {
    username,
    password,
    nickname,
  });
  return resp.data.user;
}

export async function logout(): Promise<void> {
  await api.post("/auth/logout");
}

export async function fetchMe(): Promise<UserOut | null> {
  try {
    const resp = await api.get<UserOut>("/auth/me");
    return resp.data;
  } catch (e: any) {
    if (e?.status === 401) return null;
    throw e;
  }
}

/** 小程序 WebView：用一次性 exchange_token 换取 httpOnly Cookie */
export async function exchangeMpToken(exchangeToken: string): Promise<void> {
  await api.post("/auth/mp/exchange", { exchange_token: exchangeToken });
}

/** 与创建线路接口一致的配额（UTC 日界 + 可选的岩馆管理员「所管岩馆」月界）。 */
export interface RouteCreateQuota {
  used_today: number;
  daily_limit: number | null;
  can_create_more: boolean;
  gym_admin_month_used: number | null;
  gym_admin_month_limit: number | null;
}

export async function fetchRouteCreateQuota(gymId?: string): Promise<RouteCreateQuota> {
  const resp = await api.get<RouteCreateQuota>("/auth/me/route-create-quota", {
    params: gymId ? { gym_id: gymId } : undefined,
  });
  return resp.data;
}

export async function uploadMyAvatar(file: File): Promise<UserOut> {
  const fd = new FormData();
  fd.append("file", file);
  const resp = await api.post<UserOut>("/auth/avatar", fd, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return resp.data;
}

export async function deleteMyAccount(password: string): Promise<void> {
  await api.post("/auth/delete-account", { password });
}

export async function changePassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  await api.post("/auth/change-password", {
    current_password: currentPassword,
    new_password: newPassword,
  });
}

export async function setPassword(newPassword: string): Promise<void> {
  await api.post("/auth/set-password", {
    new_password: newPassword,
  });
}

export interface UpdateMeInput {
  nickname?: string;
  bio?: string | null;
  equipped_avatar_frame_key?: string | null;
  equipped_title_prefix_key?: string | null;
}

export async function updateMe(input: UpdateMeInput): Promise<UserOut> {
  const r = await api.patch<UserOut>("/auth/me", input);
  return r.data;
}
