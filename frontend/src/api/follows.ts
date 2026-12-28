import { api } from "./client";
import type { FollowActionOut, FollowListResponse } from "../types";

export async function followUser(username: string): Promise<FollowActionOut> {
  const r = await api.post<FollowActionOut>(
    `/users/${encodeURIComponent(username)}/follow`
  );
  return r.data;
}

export async function unfollowUser(username: string): Promise<FollowActionOut> {
  const r = await api.delete<FollowActionOut>(
    `/users/${encodeURIComponent(username)}/follow`
  );
  return r.data;
}

export async function listFollowers(
  username: string,
  page = 1,
  pageSize = 20
): Promise<FollowListResponse> {
  const r = await api.get<FollowListResponse>(
    `/users/${encodeURIComponent(username)}/followers`,
    { params: { page, page_size: pageSize } }
  );
  return r.data;
}

export async function listFollowing(
  username: string,
  page = 1,
  pageSize = 20
): Promise<FollowListResponse> {
  const r = await api.get<FollowListResponse>(
    `/users/${encodeURIComponent(username)}/following`,
    { params: { page, page_size: pageSize } }
  );
  return r.data;
}
