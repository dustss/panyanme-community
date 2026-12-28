import { api } from "./client";
import type { GymBrief, UserBrief, UserRole } from "../types";

export interface AdminUserItem {
  id: string;
  username: string;
  nickname: string;
  avatar_url: string | null;
  role: UserRole;
  created_at: string;
  last_seen_at: string | null;
  gym_count: number;
  route_count: number;
  administered_gyms: GymBrief[];
}

export interface AdminUserListResponse {
  items: AdminUserItem[];
  total: number;
  page: number;
  page_size: number;
}

export async function adminListUsers(
  q: string,
  role: UserRole | "",
  page: number = 1,
  pageSize: number = 20
): Promise<AdminUserListResponse> {
  const r = await api.get<AdminUserListResponse>("/admin/users", {
    params: {
      q: q || undefined,
      role: role || undefined,
      page,
      page_size: pageSize,
    },
  });
  return r.data;
}

export async function adminUpdateUserRole(
  userId: string,
  role: UserRole
): Promise<AdminUserItem> {
  const r = await api.patch<AdminUserItem>(`/admin/users/${userId}/role`, { role });
  return r.data;
}

export async function adminDeleteUser(userId: string): Promise<void> {
  await api.delete(`/admin/users/${userId}`);
}

// --- 用户反馈 ---

export type AdminFeedbackStatus = "open" | "resolved";

export interface AdminFeedbackItem {
  id: string;
  status: AdminFeedbackStatus;
  category: string | null;
  subject: string;
  body: string;
  created_at: string;
  updated_at: string;
  created_by: UserBrief;
}

export interface AdminFeedbackListResponse {
  items: AdminFeedbackItem[];
  total: number;
  page: number;
  page_size: number;
}

export async function adminListFeedback(
  status?: AdminFeedbackStatus,
  page: number = 1,
  pageSize: number = 20
): Promise<AdminFeedbackListResponse> {
  const r = await api.get<AdminFeedbackListResponse>("/admin/feedback", {
    params: {
      status: status ?? undefined,
      page,
      page_size: pageSize,
    },
  });
  return r.data;
}

export async function adminUpdateFeedbackStatus(
  feedbackId: string,
  status: AdminFeedbackStatus
): Promise<AdminFeedbackItem> {
  const r = await api.patch<AdminFeedbackItem>(`/admin/feedback/${feedbackId}`, { status });
  return r.data;
}

// --- 视觉服务（岩壁判别）开关 ---

export interface AdminVisionGuardSettings {
  enabled: boolean;
  admin_enabled: boolean;
  env_capable: boolean;
  env_mode: string;
}

export async function adminGetVisionGuardSettings(): Promise<AdminVisionGuardSettings> {
  const r = await api.get<AdminVisionGuardSettings>("/admin/settings/vision-guard");
  return r.data;
}

export async function adminUpdateVisionGuardSettings(
  enabled: boolean
): Promise<AdminVisionGuardSettings> {
  const r = await api.patch<AdminVisionGuardSettings>("/admin/settings/vision-guard", {
    enabled,
  });
  return r.data;
}
