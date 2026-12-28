import { api } from "./client";

export type NotificationKind =
  | "gym_admin_promoted"
  | "route_tried"
  | "route_new_beta"
  | "gym_new_route"
  | "site_update"
  | "challenge_progress"
  | "challenge_ending"
  | "challenge_completed"
  | "follow_activity"
  | "new_follower"
  | "check_in_streak"
  | "achievement_earned"
  | "plan_overlap"
  | "plan_reminder";

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string | null;
  payload: Record<string, string> | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  total: number;
  unread_count: number;
  page: number;
  page_size: number;
}

export interface NotificationPreferences {
  allow_gym_admin_promoted: boolean;
  allow_route_tried: boolean;
  allow_route_new_beta: boolean;
  allow_gym_new_route: boolean;
  allow_site_update: boolean;
  allow_plan_overlap?: boolean;
  allow_plan_reminder?: boolean;
}

export async function listNotifications(
  page = 1,
  pageSize = 20
): Promise<NotificationListResponse> {
  const { data } = await api.get<NotificationListResponse>("/me/notifications", {
    params: { page, page_size: pageSize },
  });
  return data;
}

export async function patchNotificationRead(
  id: string,
  read: boolean
): Promise<NotificationItem> {
  const { data } = await api.patch<NotificationItem>(`/me/notifications/${id}`, {
    read,
  });
  return data;
}

export async function markAllNotificationsRead(): Promise<void> {
  await api.post("/me/notifications/read-all");
}

export async function getNotificationPreferences(): Promise<NotificationPreferences> {
  const { data } = await api.get<NotificationPreferences>(
    "/me/notification-preferences"
  );
  return data;
}

export async function patchNotificationPreferences(
  patch: Partial<NotificationPreferences>
): Promise<NotificationPreferences> {
  const { data } = await api.patch<NotificationPreferences>(
    "/me/notification-preferences",
    patch
  );
  return data;
}
