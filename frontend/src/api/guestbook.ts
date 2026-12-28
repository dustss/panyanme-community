import { api } from "./client";
import type {
  GuestbookLikeOut,
  GuestbookListResponse,
  GuestbookMessageOut,
} from "../types";

export async function listGuestbook(
  page = 1,
  pageSize = 20
): Promise<GuestbookListResponse> {
  const r = await api.get<GuestbookListResponse>("/guestbook", {
    params: { page, page_size: pageSize },
  });
  return r.data;
}

export async function createGuestbookMessage(body: string): Promise<GuestbookMessageOut> {
  const r = await api.post<GuestbookMessageOut>("/guestbook", { body });
  return r.data;
}

export async function deleteGuestbookMessage(messageId: string): Promise<void> {
  await api.delete(`/guestbook/${messageId}`);
}

export async function setGuestbookLike(
  messageId: string,
  liked: boolean
): Promise<GuestbookLikeOut> {
  const r = await api.put<GuestbookLikeOut>(`/guestbook/${messageId}/like`, { liked });
  return r.data;
}
