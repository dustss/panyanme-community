import { api } from "./client";
import { planDateOffset } from "../components/climbingPlanConstants";
import type {
  CityClimbingPlansResponse,
  ClimbingPlanCreatePayload,
  ClimbingPlanGroupedResponse,
  ClimbingPlanOut,
  FollowingGymsClimbingPlansResponse,
  ClimbingPlanRuleCreatePayload,
  ClimbingPlanRuleOut,
  ClimbingPlanRuleUpdatePayload,
  ClimbingPlanSuggestionsResponse,
  ClimbingPlanTimelineResponse,
  ClimbingPlanUpdatePayload,
} from "../types";

export async function createClimbingPlan(
  payload: ClimbingPlanCreatePayload
): Promise<ClimbingPlanOut> {
  const { data } = await api.post<ClimbingPlanOut>("/climbing-plans", payload);
  return data;
}

export async function listMyClimbingPlans(): Promise<ClimbingPlanOut[]> {
  const { data } = await api.get<{ items: ClimbingPlanOut[] }>("/climbing-plans/mine");
  return data.items;
}

export async function getClimbingPlan(
  planId: string,
  token?: string
): Promise<ClimbingPlanOut> {
  const { data } = await api.get<ClimbingPlanOut>(`/climbing-plans/${planId}`, {
    params: token ? { token } : undefined,
  });
  return data;
}

export async function getClimbingPlanByToken(token: string): Promise<ClimbingPlanOut> {
  const { data } = await api.get<ClimbingPlanOut>(`/climbing-plans/token/${token}`);
  return data;
}

export async function updateClimbingPlan(
  planId: string,
  payload: ClimbingPlanUpdatePayload
): Promise<ClimbingPlanOut> {
  const { data } = await api.patch<ClimbingPlanOut>(`/climbing-plans/${planId}`, payload);
  return data;
}

export async function cancelClimbingPlan(planId: string): Promise<void> {
  await api.delete(`/climbing-plans/${planId}`);
}

export async function listGymClimbingPlans(
  gymId: string,
  days = 7
): Promise<ClimbingPlanGroupedResponse> {
  const from = planDateOffset(0);
  const to = planDateOffset(Math.max(0, days - 1));
  const { data } = await api.get<ClimbingPlanGroupedResponse>(
    `/gyms/${gymId}/climbing-plans`,
    { params: { from_date: from, to_date: to } }
  );
  return data;
}

export async function listUserClimbingPlans(username: string): Promise<ClimbingPlanOut[]> {
  const { data } = await api.get<{ items: ClimbingPlanOut[] }>(
    `/users/${encodeURIComponent(username)}/climbing-plans`
  );
  return data.items;
}

export async function listCityClimbingPlans(city: string): Promise<CityClimbingPlansResponse> {
  const { data } = await api.get<CityClimbingPlansResponse>(
    `/cities/${encodeURIComponent(city)}/climbing-plans`
  );
  return data;
}

export async function getClimbingPlanSuggestions(): Promise<ClimbingPlanSuggestionsResponse> {
  const { data } = await api.get<ClimbingPlanSuggestionsResponse>(
    "/climbing-plans/suggestions"
  );
  return data;
}

export async function mergeClimbingPlanGroup(planIds: string[]): Promise<string> {
  const { data } = await api.post<{ plan_group_id: string }>(
    "/climbing-plans/merge-group",
    { plan_ids: planIds }
  );
  return data.plan_group_id;
}

export async function getClimbingPlanTimeline(
  days = 7
): Promise<ClimbingPlanTimelineResponse> {
  const { data } = await api.get<ClimbingPlanTimelineResponse>(
    "/climbing-plans/timeline",
    { params: { days } }
  );
  return data;
}

export async function getFollowingGymsClimbingPlans(
  days = 7
): Promise<FollowingGymsClimbingPlansResponse> {
  const { data } = await api.get<FollowingGymsClimbingPlansResponse>(
    "/me/following-gyms/climbing-plans",
    { params: { days } }
  );
  return data;
}

export async function listMyClimbingPlanRules(): Promise<ClimbingPlanRuleOut[]> {
  const { data } = await api.get<{ items: ClimbingPlanRuleOut[] }>(
    "/climbing-plan-rules/mine"
  );
  return data.items;
}

export async function createClimbingPlanRule(
  payload: ClimbingPlanRuleCreatePayload
): Promise<ClimbingPlanRuleOut> {
  const { data } = await api.post<ClimbingPlanRuleOut>("/climbing-plan-rules", payload);
  return data;
}

export async function updateClimbingPlanRule(
  ruleId: string,
  payload: ClimbingPlanRuleUpdatePayload
): Promise<ClimbingPlanRuleOut> {
  const { data } = await api.patch<ClimbingPlanRuleOut>(
    `/climbing-plan-rules/${ruleId}`,
    payload
  );
  return data;
}

export async function deleteClimbingPlanRule(ruleId: string): Promise<void> {
  await api.delete(`/climbing-plan-rules/${ruleId}`);
}

export const TIME_SLOT_LABELS: Record<string, string> = {
  slot_1300_1530: "13:00–15:30 到馆",
  slot_1531_1800: "15:31–18:00 到馆",
  slot_1801_plus: "18:01 后到馆",
  morning: "上午",
  afternoon: "下午",
  evening: "晚上",
  custom: "自定义",
};

export function formatPlanDate(dateStr: string): string {
  try {
    const d = new Date(`${dateStr}T12:00:00`);
    return d.toLocaleDateString("zh-CN", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  } catch {
    return dateStr;
  }
}

export function formatPlanGroupLabel(planDate: string, timeSlot: string): string {
  return `${formatPlanDate(planDate)} ${TIME_SLOT_LABELS[timeSlot] ?? timeSlot}`;
}
