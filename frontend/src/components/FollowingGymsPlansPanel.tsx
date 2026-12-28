import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import {
  formatPlanGroupLabel,
  getFollowingGymsClimbingPlans,
  TIME_SLOT_LABELS,
} from "../api/climbingPlans";
import { useAuth } from "../auth/AuthContext";
import { Loading, ErrorBlock } from "./Loading";
import { ClimbingPlanCard } from "./ClimbingPlanCard";
import { planDateOffset } from "./climbingPlanConstants";
import { gymPath } from "../utils/seoPaths";
import type { ClimbingPlanGroup } from "../types";

const FOLLOWING_GYM_PLAN_DAYS = 7;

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

export function FollowingGymsPlansPanel() {
  const { user } = useAuth();
  const today = planDateOffset(0);

  const plans = useQuery({
    queryKey: ["following-gyms-climbing-plans", FOLLOWING_GYM_PLAN_DAYS],
    queryFn: () => getFollowingGymsClimbingPlans(FOLLOWING_GYM_PLAN_DAYS),
    enabled: !!user,
  });

  const hasAnyPlans = (plans.data?.total_plans ?? 0) > 0;

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <div>
        <h2 className="text-sm font-semibold text-ink-900">关注岩馆 · 近 {FOLLOWING_GYM_PLAN_DAYS} 天约爬</h2>
        <p className="mt-0.5 text-xs text-ink-500">
          你关注的岩馆里，岩友最近发布的公开攀爬计划
        </p>
      </div>

      <div className="mt-4 space-y-4">
        {plans.isLoading && <Loading />}
        {plans.isError && <ErrorBlock message="加载关注岩馆约爬失败" />}
        {!plans.isLoading && !plans.isError && !hasAnyPlans && (
          <p className="rounded-lg border border-dashed border-ink-200 py-6 text-center text-xs text-ink-500">
            近 {FOLLOWING_GYM_PLAN_DAYS} 天暂无关注岩馆的公开约爬，去岩馆页看看或自己发一个吧。
          </p>
        )}
        {plans.data?.gyms.map((item) => (
          <div key={item.gym.id} className="rounded-xl border border-ink-100 bg-ink-50/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                to={gymPath(item.gym)}
                className="text-sm font-semibold text-ink-900 hover:underline"
              >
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
