import { Link } from "react-router-dom";
import { useQueries, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { listNearbyGyms } from "../api/checkins";
import { listGymClimbingPlans, TIME_SLOT_LABELS, formatPlanGroupLabel } from "../api/climbingPlans";
import { useUserPositionForApi } from "../hooks/useUserPositionForApi";
import { Loading, ErrorBlock } from "./Loading";
import { ClimbingPlanCard } from "./ClimbingPlanCard";
import { planDateOffset } from "./climbingPlanConstants";
import { gymPath } from "../utils/seoPaths";
import type { ClimbingPlanGroup } from "../types";

const NEARBY_GYM_PLAN_DAYS = 7;
const MAX_NEARBY_GYMS = 6;

function formatDayHeading(planDate: string, isToday: boolean): string {
  const d = new Date(`${planDate}T12:00:00+08:00`);
  const weekday = d.toLocaleDateString("zh-CN", { weekday: "short", timeZone: "Asia/Shanghai" });
  const md = d.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric", timeZone: "Asia/Shanghai" });
  return `${isToday ? "今天" : weekday} · ${md}`;
}

function groupPlansByDate(groups: ClimbingPlanGroup[]) {
  const byDate = new Map<string, ClimbingPlanGroup[]>();
  for (const group of groups) {
    const list = byDate.get(group.plan_date) ?? [];
    list.push(group);
    byDate.set(group.plan_date, list);
  }
  return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function NearbyGymsPlansPanel() {
  const today = planDateOffset(0);
  const { position, locating, locError, refreshPosition } = useUserPositionForApi();

  const nearby = useQuery({
    queryKey: ["nearby-gyms-plans", position?.latitude, position?.longitude, position?.coordType],
    queryFn: () =>
      listNearbyGyms(position!.latitude, position!.longitude, {
        sort: "distance",
        radiusM: 15000,
        coordType: position!.coordType,
      }),
    enabled: !!position,
  });

  const gymItems = (nearby.data?.items ?? []).slice(0, MAX_NEARBY_GYMS);

  const planQueries = useQueries({
    queries: gymItems.map((item) => ({
      queryKey: ["gym-climbing-plans", item.gym.id, NEARBY_GYM_PLAN_DAYS],
      queryFn: () => listGymClimbingPlans(item.gym.id, NEARBY_GYM_PLAN_DAYS),
      enabled: !!item.gym.id,
    })),
  });

  const gymsWithPlans = gymItems
    .map((item, idx) => {
      const data = planQueries[idx]?.data;
      if (!data || data.total_plans <= 0) return null;
      return { gym: item.gym, groups: data.groups, total_plans: data.total_plans };
    })
    .filter((row): row is NonNullable<typeof row> => row != null);

  const plansLoading = nearby.isLoading || planQueries.some((q) => q.isLoading);

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink-900">附近岩馆 · 近 {NEARBY_GYM_PLAN_DAYS} 天约爬</h2>
          <p className="mt-0.5 text-xs text-ink-500">根据你的位置展示周边岩馆的公开攀爬计划</p>
        </div>
        <button
          type="button"
          className="text-xs text-ink-600 underline"
          disabled={locating}
          onClick={() => void refreshPosition(true)}
        >
          {locating ? "定位中…" : "刷新位置"}
        </button>
      </div>

      <div className="mt-4 space-y-4">
        {locError && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {locError}
            <button
              type="button"
              className="ml-2 underline"
              onClick={() => void refreshPosition(true)}
            >
              重试
            </button>
          </p>
        )}

        {!position && !locating && !locError && (
          <p className="rounded-lg border border-dashed border-ink-200 py-6 text-center text-xs text-ink-500">
            需要位置权限以展示附近岩馆的约爬情况。
            <button type="button" className="ml-1 underline" onClick={() => void refreshPosition(true)}>
              获取位置
            </button>
          </p>
        )}

        {position && plansLoading && <Loading />}
        {nearby.isError && <ErrorBlock message="加载附近岩馆失败" />}

        {position && !plansLoading && !nearby.isError && gymsWithPlans.length === 0 && (
          <p className="rounded-lg border border-dashed border-ink-200 py-6 text-center text-xs text-ink-500">
            附近岩馆近 {NEARBY_GYM_PLAN_DAYS} 天暂无公开约爬，去岩馆页看看或登录后自己发一个吧。
          </p>
        )}

        {gymsWithPlans.map((item) => (
          <div key={item.gym.id} className="rounded-xl border border-ink-100 bg-ink-50/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link to={gymPath(item.gym)} className="text-sm font-semibold text-ink-900 hover:underline">
                {item.gym.name}
              </Link>
              <span className="text-xs text-ink-500">
                {item.gym.city} · {item.total_plans} 条计划
              </span>
            </div>
            <div className="mt-3 space-y-3">
              {groupPlansByDate(item.groups).map(([planDate, dayGroups]) => (
                <div
                  key={`${item.gym.id}-${planDate}`}
                  className={clsx(
                    "rounded-lg border p-2.5",
                    planDate === today ? "border-brand-200 bg-brand-50/30" : "border-ink-100 bg-white",
                  )}
                >
                  <h3 className="text-xs font-semibold text-ink-900">
                    {formatDayHeading(planDate, planDate === today)}
                  </h3>
                  <div className="mt-2 space-y-2">
                    {dayGroups.map((group) => (
                      <div
                        key={`${group.plan_date}-${group.time_slot}-${group.starts_at ?? ""}`}
                        className={clsx(
                          "rounded-lg border bg-white p-2",
                          group.count >= 2 ? "border-brand-200" : "border-ink-100",
                        )}
                      >
                        <div className="mb-2 text-xs font-medium text-ink-800">
                          {TIME_SLOT_LABELS[group.time_slot] ??
                            formatPlanGroupLabel(group.plan_date, group.time_slot).split(" ").slice(-1)}
                          <span className="ml-1 font-normal text-ink-500">· {group.count} 人</span>
                        </div>
                        <div className="space-y-2">
                          {group.plans.map((plan) => (
                            <ClimbingPlanCard key={plan.id} plan={plan} showShare />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
