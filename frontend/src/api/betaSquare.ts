import { api } from "./client";
import type { BetaSquareFeedResponse } from "../types";

export async function fetchBetaSquareFeed(
  limit: number = 5,
  excludeKeys: string[] = [],
): Promise<BetaSquareFeedResponse> {
  const { data } = await api.get<BetaSquareFeedResponse>("/beta-square/feed", {
    params: {
      limit,
      exclude_keys: excludeKeys.length > 0 ? excludeKeys.join(",") : undefined,
    },
  });
  return data;
}
