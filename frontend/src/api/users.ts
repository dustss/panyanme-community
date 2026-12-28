import { api } from "./client";
import type { MyFeedListResponse, UserProfile } from "../types";

export async function getUserProfile(username: string): Promise<UserProfile> {
  const r = await api.get<UserProfile>(`/users/${encodeURIComponent(username)}`);
  return r.data;
}

export async function listUserInteractions(
  username: string,
  page = 1,
  pageSize = 20
): Promise<MyFeedListResponse> {
  const r = await api.get<MyFeedListResponse>(
    `/users/${encodeURIComponent(username)}/interactions`,
    { params: { page, page_size: pageSize } }
  );
  return r.data;
}
