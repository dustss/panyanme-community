import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import { ClimbingPlanCard } from "../components/ClimbingPlanCard";
import { ClimbingPlanForm } from "../components/ClimbingPlanForm";
import {
  formatPlanGroupLabel,
  getClimbingPlan,
  getClimbingPlanByToken,
} from "../api/climbingPlans";
import { useAuth } from "../auth/AuthContext";
import { applySeo } from "../utils/seo";
import { gymPath } from "../utils/seoPaths";
import { ShareLinkButton } from "../components/ShareLinkButton";

export function ClimbingPlanDetail() {
  const { planId, token } = useParams<{ planId?: string; token?: string }>();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const [joinOpen, setJoinOpen] = useState(false);

  const isTokenRoute = !!token;
  const queryToken = searchParams.get("token") ?? undefined;

  const plan = useQuery({
    queryKey: ["climbing-plan", planId ?? token, queryToken],
    queryFn: () => {
      if (isTokenRoute && token) return getClimbingPlanByToken(token);
      if (planId) return getClimbingPlan(planId, queryToken);
      throw new Error("invalid");
    },
    enabled: !!(planId || token),
  });

  const seoTitle = useMemo(() => {
    if (!plan.data?.gym || !plan.data.user) return "攀爬计划";
    return `${plan.data.user.nickname} · ${formatPlanGroupLabel(plan.data.plan_date, plan.data.time_slot)} · ${plan.data.gym.name}`;
  }, [plan.data]);

  applySeo({
    title: seoTitle,
    description: plan.data?.note ?? plan.data?.gym?.name ?? "室内攀岩约爬计划",
    path: plan.data?.share_path ?? `/plans/${planId ?? ""}`,
  });

  const loginTo = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-lg flex-1 px-4 py-6">
        <Link to="/" className="text-xs text-ink-500 hover:text-ink-900">
          ← 返回首页
        </Link>

        {plan.isLoading && <Loading />}
        {plan.isError && <ErrorBlock message="计划不存在、已结束或无权查看" />}

        {plan.data && (
          <div className="mt-4 space-y-4">
            <div className="rounded-2xl border border-ink-200 bg-white p-4">
              <h1 className="text-lg font-semibold text-ink-900">攀爬计划</h1>
              <p className="mt-2 text-sm text-ink-700">
                {formatPlanGroupLabel(plan.data.plan_date, plan.data.time_slot)}
              </p>
              {plan.data.gym && (
                <Link
                  to={gymPath(plan.data.gym)}
                  className="mt-1 inline-block text-sm text-brand-700 hover:underline"
                >
                  {plan.data.gym.name} · {plan.data.gym.city}
                </Link>
              )}
              {plan.data.note && (
                <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-700">
                  {plan.data.note}
                </p>
              )}
              <div className="mt-4">
                <ClimbingPlanCard plan={plan.data} showShare />
              </div>
            </div>

            {!plan.data.is_mine && (
              <section className="rounded-2xl border border-ink-200 bg-white p-4">
                <h2 className="text-sm font-semibold text-ink-900">我也在这个时段来</h2>
                <p className="mt-1 text-xs text-ink-500">
                  发布你自己的计划，同时间段的人会出现在岩馆页
                </p>
                {user ? (
                  joinOpen && plan.data.gym ? (
                    <div className="mt-3">
                      <ClimbingPlanForm
                        gymId={plan.data.gym_id}
                        gymName={plan.data.gym.name}
                        prefill={{
                          gymId: plan.data.gym_id,
                          planDate: plan.data.plan_date,
                          timeSlot: plan.data.time_slot,
                        }}
                        compact
                        onSuccess={() => setJoinOpen(false)}
                        onCancel={() => setJoinOpen(false)}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary mt-3 text-xs"
                      onClick={() => setJoinOpen(true)}
                    >
                      +1 我也来
                    </button>
                  )
                ) : (
                  <Link to={loginTo} className="btn btn-primary mt-3 inline-block text-xs">
                    登录后发布计划
                  </Link>
                )}
              </section>
            )}

            {plan.data.share_path && (
              <ShareLinkButton
                path={plan.data.share_path}
                label="复制邀请链接"
                className="btn w-full text-sm"
                shareText={
                  plan.data.gym
                    ? `${formatPlanGroupLabel(plan.data.plan_date, plan.data.time_slot)} 去 ${plan.data.gym.name}，一起来攀吗？`
                    : undefined
                }
              />
            )}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
