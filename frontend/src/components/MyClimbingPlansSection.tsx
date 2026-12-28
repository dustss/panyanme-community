import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  cancelClimbingPlan,
  formatPlanGroupLabel,
  listMyClimbingPlans,
} from "../api/climbingPlans";
import { Loading, ErrorBlock } from "./Loading";
import { ClimbingPlanForm } from "./ClimbingPlanForm";
import { ShareLinkButton } from "./ShareLinkButton";
import { gymPath } from "../utils/seoPaths";
import type { ClimbingPlanOut } from "../types";

export function MyClimbingPlansSection() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<ClimbingPlanOut | null>(null);
  const [creatingGymId, setCreatingGymId] = useState<string | null>(null);

  const plans = useQuery({
    queryKey: ["my-climbing-plans"],
    queryFn: listMyClimbingPlans,
  });

  const cancelMut = useMutation({
    mutationFn: cancelClimbingPlan,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-climbing-plans"] });
      void qc.invalidateQueries({ queryKey: ["gym-climbing-plans"] });
    },
  });

  const refresh = () => {
    setEditing(null);
    setCreatingGymId(null);
    void qc.invalidateQueries({ queryKey: ["my-climbing-plans"] });
    void qc.invalidateQueries({ queryKey: ["gym-climbing-plans"] });
  };

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink-900">我的攀爬计划</h2>
          <p className="mt-0.5 text-xs text-ink-500">最多 10 条单次计划 · 重复规则另计</p>
        </div>
        <Link to="/my/climbing-plans" className="btn btn-primary text-xs">
          管理攀岩计划
        </Link>
      </div>

      {plans.isLoading && <div className="mt-3"><Loading /></div>}
      {plans.isError && <ErrorBlock message="加载失败" />}

      {plans.data && plans.data.length === 0 && (
        <p className="mt-4 text-center text-xs text-ink-500">
          还没有攀爬计划。在岩馆页点击「我要来攀」即可创建。
        </p>
      )}

      {plans.data && plans.data.length > 0 && (
        <ul className="mt-4 space-y-3">
          {plans.data.map((plan) => (
            <li
              key={plan.id}
              className="rounded-xl border border-ink-100 p-3 text-sm"
            >
              {editing?.id === plan.id && plan.gym ? (
                <ClimbingPlanForm
                  gymId={plan.gym_id}
                  gymName={plan.gym.name}
                  existing={plan}
                  compact
                  onSuccess={refresh}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <>
                  <div className="font-medium text-ink-900">
                    {formatPlanGroupLabel(plan.plan_date, plan.time_slot)}
                  </div>
                  {plan.gym && (
                    <Link
                      to={gymPath(plan.gym)}
                      className="mt-0.5 block text-xs text-ink-500 hover:underline"
                    >
                      {plan.gym.name} · {plan.gym.city}
                    </Link>
                  )}
                  {plan.note && (
                    <p className="mt-1 text-xs text-ink-600">「{plan.note}」</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <ShareLinkButton
                      path={plan.share_path ?? `/plans/${plan.id}`}
                      label="分享约爬"
                      className="btn text-[11px]"
                    />
                    <button
                      type="button"
                      className="btn text-[11px]"
                      onClick={() => setEditing(plan)}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      className="text-[11px] text-red-600 hover:underline"
                      disabled={cancelMut.isPending}
                      onClick={() => {
                        if (window.confirm("确定取消这条攀爬计划？")) {
                          cancelMut.mutate(plan.id);
                        }
                      }}
                    >
                      取消
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {creatingGymId && (
        <div className="mt-4">
          <ClimbingPlanForm
            gymId={creatingGymId}
            onSuccess={refresh}
            onCancel={() => setCreatingGymId(null)}
          />
        </div>
      )}
    </section>
  );
}
