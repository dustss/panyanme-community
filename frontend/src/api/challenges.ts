import { api } from "./client";
import type { GymChallengeListResponse, GymChallengeOut, GymOpsStatsOut } from "../types";

export async function listGymChallenges(
  gymId: string,
  status = "active"
): Promise<GymChallengeListResponse> {
  const { data } = await api.get<GymChallengeListResponse>(
    `/gyms/${gymId}/challenges`,
    { params: { status } }
  );
  return data;
}

export async function createGymChallenge(
  gymId: string,
  body: Record<string, unknown>
): Promise<GymChallengeOut> {
  const { data } = await api.post<GymChallengeOut>(
    `/gyms/${gymId}/challenges`,
    body
  );
  return data;
}

export async function updateGymChallenge(
  gymId: string,
  challengeId: string,
  body: Record<string, unknown>
): Promise<GymChallengeOut> {
  const { data } = await api.patch<GymChallengeOut>(
    `/gyms/${gymId}/challenges/${challengeId}`,
    body
  );
  return data;
}

export async function joinGymChallenge(
  gymId: string,
  challengeId: string
): Promise<GymChallengeOut> {
  const { data } = await api.post<GymChallengeOut>(
    `/gyms/${gymId}/challenges/${challengeId}/join`
  );
  return data;
}

export async function listMyChallenges(): Promise<GymChallengeListResponse> {
  const { data } = await api.get<GymChallengeListResponse>("/me/challenges");
  return data;
}

export async function getGymOpsStats(gymId: string): Promise<GymOpsStatsOut> {
  const { data } = await api.get<GymOpsStatsOut>(`/gyms/${gymId}/ops-stats`);
  return data;
}
