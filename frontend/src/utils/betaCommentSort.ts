import type { BetaCommentSort, CommentOut } from "../types";

export const BETA_COMMENT_SORT_STORAGE_KEY = "indoorclimbing.routeDetail.betaSort";

export function readBetaCommentSort(): BetaCommentSort {
  if (typeof window === "undefined") return "top";
  const raw = window.localStorage.getItem(BETA_COMMENT_SORT_STORAGE_KEY);
  return raw === "latest" ? "latest" : "top";
}

export function compareBetaComments(
  a: CommentOut,
  b: CommentOut,
  sort: BetaCommentSort
): number {
  const scoreA = (a.like_count ?? 0) - (a.dislike_count ?? 0);
  const scoreB = (b.like_count ?? 0) - (b.dislike_count ?? 0);
  const timeA = new Date(a.updated_at).getTime();
  const timeB = new Date(b.updated_at).getTime();
  if (sort === "latest") {
    if (timeB !== timeA) return timeB - timeA;
    return scoreB - scoreA;
  }
  if (scoreB !== scoreA) return scoreB - scoreA;
  return timeB - timeA;
}
