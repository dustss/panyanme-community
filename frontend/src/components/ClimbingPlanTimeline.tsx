import { Link } from "react-router-dom";
import type { ClimbingPlanTimelineResponse } from "../types";
import { TIME_SLOT_LABELS } from "../api/climbingPlans";
import { gymPath } from "../utils/seoPaths";

interface Props {
  data: ClimbingPlanTimelineResponse;
  onCancelPlan?: (planId: string) => void;
  cancellingId?: string | null;
}

function formatDayTitle(planDate: string, weekdayLabel: string, isToday: boolean): string {
  const d = new Date(`${planDate}T12:00:00`);
  const md = d.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
  return `${isToday ? "今天" : weekdayLabel} · ${md}`;
}

export function ClimbingPlanTimeline({ data, onCancelPlan, cancellingId }: Props) {
  return (
    <div className="space-y-3">
      {data.items.map((day) => (
        <section
          key={day.plan_date}
          className={`rounded-xl border p-3 ${
            day.is_today ? "border-brand-300 bg-brand-50/40" : "border-ink-200 bg-white"
          }`}
        >
          <h3 className="text-sm font-semibold text-ink-900">
            {formatDayTitle(day.plan_date, day.weekday_label, day.is_today)}
          </h3>
          {day.plans.length === 0 ? (
            <p className="mt-2 text-xs text-ink-500">暂无计划</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {day.plans.map((plan) => (
                <li
                  key={plan.id}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-ink-50/80 px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-ink-900">
                      {plan.time_slot_label ?? TIME_SLOT_LABELS[plan.time_slot] ?? plan.time_slot}
                      {plan.source === "rule" && (
                        <span className="ml-2 text-[10px] font-normal text-ink-500">重复</span>
                      )}
                    </div>
                    {plan.gym && (
                      <Link
                        to={gymPath(plan.gym)}
                        className="text-xs text-brand-700 hover:underline"
                      >
                        {plan.gym.name} · {plan.gym.city}
                      </Link>
                    )}
                    {plan.note && (
                      <p className="mt-0.5 text-xs text-ink-600">「{plan.note}」</p>
                    )}
                  </div>
                  {onCancelPlan && (
                    <button
                      type="button"
                      className="text-[11px] text-red-600 hover:underline"
                      disabled={cancellingId === plan.id}
                      onClick={() => onCancelPlan(plan.id)}
                    >
                      取消
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
