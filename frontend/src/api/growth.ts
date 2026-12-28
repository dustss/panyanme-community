import { api } from "./client";
import type {
  FollowingFeedResponse,
  GymBrief,
  OnboardingAdvanceResult,
  OnboardingStatus,
  UserAchievementOut,
} from "../types";

export async function getOnboardingStatus(): Promise<OnboardingStatus> {
  const { data } = await api.get<OnboardingStatus>("/me/onboarding");
  return data;
}

export async function advanceOnboarding(body: {
  action: string;
  gym_id?: string;
  route_id?: string;
}): Promise<OnboardingAdvanceResult> {
  const { data } = await api.post<OnboardingAdvanceResult>("/me/onboarding", body);
  return data;
}

export async function listMyAchievements(): Promise<UserAchievementOut[]> {
  const { data } = await api.get<UserAchievementOut[]>("/me/achievements");
  return data;
}

export async function listFavoriteGyms(): Promise<GymBrief[]> {
  const { data } = await api.get<GymBrief[]>("/me/favorite-gyms");
  return data;
}

export async function getFollowingFeed(
  page = 1,
  pageSize = 20
): Promise<FollowingFeedResponse> {
  const { data } = await api.get<FollowingFeedResponse>("/me/following-feed", {
    params: { page, page_size: pageSize },
  });
  return data;
}
