import { api } from "./client";
import type {
  AdminCommentListResponse,
  BetaCommentSort,
  BetaPostListResponse,
  BetaPostOut,
  BetaPostSource,
  BetaVoteChoice,
  BetaVoteOut,
  CommentListResponse,
  CommentOut,
  InteractionOut,
  MyFeedListResponse,
  TryOut,
} from "../types";

export interface InteractionInput {
  completed?: boolean;
  comment?: string | null;
  media_asset_ids?: string[];
}

export async function upsertInteraction(
  routeId: string,
  input: InteractionInput
): Promise<InteractionOut> {
  const r = await api.put<InteractionOut>(`/routes/${routeId}/interaction`, input);
  return r.data;
}

export async function incrementRouteTry(routeId: string): Promise<TryOut> {
  const r = await api.post<TryOut>(`/routes/${routeId}/try`);
  return r.data;
}

export async function deleteMyInteraction(routeId: string): Promise<void> {
  await api.delete(`/routes/${routeId}/interaction`);
}

export async function listComments(
  routeId: string,
  page: number = 1,
  pageSize: number = 20,
  sort: BetaCommentSort = "top"
): Promise<CommentListResponse> {
  const r = await api.get<CommentListResponse>(`/routes/${routeId}/comments`, {
    params: { page, page_size: pageSize, sort },
  });
  return r.data;
}

export async function listBetaPosts(
  routeId: string,
  page = 1,
  pageSize = 20
): Promise<BetaPostListResponse> {
  const r = await api.get<BetaPostListResponse>(`/routes/${routeId}/beta-posts`, {
    params: { page, page_size: pageSize },
  });
  return r.data;
}

export async function createBetaPost(
  routeId: string,
  input: {
    body_text?: string | null;
    media_asset_ids?: string[];
    source?: BetaPostSource;
  }
): Promise<BetaPostOut> {
  const r = await api.post<BetaPostOut>(`/routes/${routeId}/beta-posts`, input);
  return r.data;
}

export async function upsertBetaPostVote(
  routeId: string,
  postId: string,
  vote: BetaVoteChoice | null
): Promise<BetaVoteOut> {
  const r = await api.put<BetaVoteOut>(`/routes/${routeId}/beta-posts/${postId}/vote`, {
    vote,
  });
  return r.data;
}

export async function upsertBetaVote(
  routeId: string,
  authorUserId: string,
  vote: BetaVoteChoice | null
): Promise<BetaVoteOut> {
  const r = await api.put<BetaVoteOut>(
    `/routes/${routeId}/comments/${authorUserId}/vote`,
    { vote }
  );
  return r.data;
}

export async function adminClearComment(routeId: string, userId: string): Promise<void> {
  await api.delete(`/routes/${routeId}/comments/${userId}`);
}

export async function moderateCommentUpdate(
  routeId: string,
  userId: string,
  comment: string
): Promise<CommentOut> {
  const r = await api.patch<CommentOut>(`/routes/${routeId}/comments/${userId}`, { comment });
  return r.data;
}

export async function listMyInteractions(
  page: number = 1,
  pageSize: number = 20
): Promise<MyFeedListResponse> {
  const r = await api.get<MyFeedListResponse>("/me/interactions", {
    params: { page, page_size: pageSize },
  });
  return r.data;
}

export async function adminListComments(
  q: string,
  page: number = 1,
  pageSize: number = 20
): Promise<AdminCommentListResponse> {
  const r = await api.get<AdminCommentListResponse>("/admin/comments", {
    params: { q: q || undefined, page, page_size: pageSize },
  });
  return r.data;
}
