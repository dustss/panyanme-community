import { api } from "./client";
import type { ActivityListResponse } from "../types";

export async function listUserActivities(
  username: string,
  page = 1,
  pageSize = 20
): Promise<ActivityListResponse> {
  const r = await api.get<ActivityListResponse>(
    `/users/${encodeURIComponent(username)}/activities`,
    { params: { page, page_size: pageSize } }
  );
  return r.data;
}

export async function listMyActivities(
  page = 1,
  pageSize = 20
): Promise<ActivityListResponse> {
  const r = await api.get<ActivityListResponse>("/me/activities", {
    params: { page, page_size: pageSize },
  });
  return r.data;
}
