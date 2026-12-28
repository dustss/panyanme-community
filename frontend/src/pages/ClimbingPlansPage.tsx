import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import { ClimbingPlanTimeline } from "../components/ClimbingPlanTimeline";
import { ClimbingPlanForm } from "../components/ClimbingPlanForm";
import { ClimbingPlanRuleForm } from "../components/ClimbingPlanRuleForm";
import { FollowingGymsPlansPanel } from "../components/FollowingGymsPlansPanel";
import { NearbyGymsPlansPanel } from "../components/NearbyGymsPlansPanel";
import { SameCityPeersPanel } from "../components/SameCityPeersPanel";
import { InlineAuthPanel } from "../components/InlineAuthPanel";
import { OnboardingTasksCard } from "../components/OnboardingBanner";
import { useAuth } from "../auth/AuthContext";
import {
  cancelClimbingPlan,
  deleteClimbingPlanRule,
  getClimbingPlanTimeline,
  listMyClimbingPlanRules,
  listMyClimbingPlans,
  TIME_SLOT_LABELS,
} from "../api/climbingPlans";
import { gymPath } from "../utils/seoPaths";
import type { ClimbingPlanRuleOut } from "../types";

type Tab = "timeline" | "single" | "rules";

function GuestPlanPreview() {
  return (
    <section className="rounded-2xl border border-brand-200 bg-brand-50/40 p-4">
      <p className="text-sm font-semibold text-ink-900">约爬不是日历，是给朋友的邀请</p>
      <p className="mt-1 text-xs leading-relaxed text-ink-600">
        选岩馆和时段后，会出现在关注岩馆的近 7 天时间轴里；也可以复制链接发给朋友。
      </p>
      <div className="mt-3 rounded-xl border border-brand-100 bg-white p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-ink-900">周六 18:01 后到馆</span>
          <span className="rounded-full bg-brand-50 px-2 py-0.5 text-brand-800">2 人可能同场</span>
        </div>
        <p className="mt-1 text-ink-500">星空攀岩 · 适合 V0-V4，一起刷新手友好线路</p>
      </div>
    </section>
  );
}

export function ClimbingPlansPage({ shell = false }: { shell?: boolean }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("timeline");
  const [authOpen, setAuthOpen] = useState(false);
  const [showSingleForm, setShowSingleForm] = useState(false);
  const [showRuleForm, setShowRuleForm] = useState(false);
  const [editingRule, setEditingRule] = useState<ClimbingPlanRuleOut | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const timeline = useQuery({
    queryKey: ["climbing-plan-timeline"],
    queryFn: () => getClimbingPlanTimeline(7),
    enabled: !!user,
  });

  const singles = useQuery({
    queryKey: ["my-climbing-plans"],
    queryFn: listMyClimbingPlans,
    enabled: !!user,
  });

  const rules = useQuery({
    queryKey: ["my-climbing-plan-rules"],
    queryFn: listMyClimbingPlanRules,
    enabled: !!user,
  });

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ["climbing-plan-timeline"] });
    void qc.invalidateQueries({ queryKey: ["my-climbing-plans"] });
    void qc.invalidateQueries({ queryKey: ["my-climbing-plan-rules"] });
    void qc.invalidateQueries({ queryKey: ["gym-climbing-plans"] });
    void qc.invalidateQueries({ queryKey: ["following-gyms-climbing-plans"] });
  };

  const cancelMut = useMutation({
    mutationFn: cancelClimbingPlan,
    onMutate: (id) => setCancellingId(id),
    onSettled: () => setCancellingId(null),
    onSuccess: refreshAll,
  });

  const deleteRuleMut = useMutation({
    mutationFn: deleteClimbingPlanRule,
    onSuccess: refreshAll,
  });

  const tabs: { id: Tab; label: string }[] = [
    { id: "timeline", label: "近 7 天时间轴" },
    { id: "single", label: "单次计划" },
    { id: "rules", label: "重复规则" },
  ];

  const inner = (
      <div className={shell ? "space-y-4 px-4 py-4" : "mx-auto w-full max-w-2xl flex-1 px-4 py-4 md:py-6"}>
        {!shell && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-semibold text-ink-900">攀岩计划</h1>
              <p className="mt-1 text-xs text-ink-500">
                单次或每周重复；近 7 天按时间轴查看
              </p>
            </div>
            <Link to="/my" className="text-xs text-ink-500 hover:underline">
              返回我的
            </Link>
          </div>
        )}

        {user && shell && (
          <OnboardingTasksCard compact />
        )}

        {user ? (
          shell ? (
            <>
              <SameCityPeersPanel />
              <FollowingGymsPlansPanel />
            </>
          ) : (
            <SameCityPeersPanel />
          )
        ) : (
          <>
            <SameCityPeersPanel />
            <NearbyGymsPlansPanel />
            <GuestPlanPreview />
          </>
        )}

        {!user && (
          <div className="mt-4 rounded-2xl border border-ink-200 bg-white p-4 text-center">
            <p className="text-xs text-ink-500">
              登录后可管理个人攀爬计划、查看关注岩馆的约爬动态
            </p>
            <button
              type="button"
              className="btn btn-primary mt-3 text-xs"
              onClick={() => setAuthOpen((open) => !open)}
            >
              {authOpen ? "收起" : "登录 / 注册"}
            </button>
            {authOpen && (
              <div className="mt-3 text-left">
                <InlineAuthPanel onSuccess={() => setAuthOpen(false)} />
              </div>
            )}
          </div>
        )}

        {user && (
        <div className="mt-4 flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={clsx(
                "rounded-lg border px-3 py-1.5 text-xs",
                tab === t.id
                  ? "border-ink-900 bg-ink-900 text-white"
                  : "border-ink-300 bg-white text-ink-700"
              )}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        )}

        {user && tab === "timeline" && (
          <section className="mt-4">
            {timeline.isLoading && <Loading />}
            {timeline.isError && <ErrorBlock message="加载时间轴失败" />}
            {timeline.data && (
              <ClimbingPlanTimeline
                data={timeline.data}
                cancellingId={cancellingId}
                onCancelPlan={(id) => {
                  if (window.confirm("确定取消这次攀爬计划？")) {
                    cancelMut.mutate(id);
                  }
                }}
              />
            )}
          </section>
        )}

        {user && tab === "single" && (
          <section className="mt-4 space-y-4">
            {!showSingleForm ? (
              <button
                type="button"
                className="btn btn-primary text-xs"
                onClick={() => setShowSingleForm(true)}
              >
                新建单次计划
              </button>
            ) : (
              <ClimbingPlanForm
                onSuccess={() => {
                  setShowSingleForm(false);
                  refreshAll();
                }}
                onCancel={() => setShowSingleForm(false)}
              />
            )}
            {singles.isLoading && <Loading />}
            {singles.data && singles.data.length > 0 && (
              <ul className="space-y-2">
                {singles.data
                  .filter((p) => p.source !== "rule")
                  .map((plan) => (
                    <li
                      key={plan.id}
                      className="rounded-xl border border-ink-200 bg-white p-3 text-sm"
                    >
                      <div className="font-medium">
                        {plan.plan_date}{" "}
                        {plan.time_slot_label ?? TIME_SLOT_LABELS[plan.time_slot]}
                      </div>
                      {plan.gym && (
                        <Link
                          to={gymPath(plan.gym)}
                          className="text-xs text-ink-500 hover:underline"
                        >
                          {plan.gym.name}
                        </Link>
                      )}
                    </li>
                  ))}
              </ul>
            )}
          </section>
        )}

        {user && tab === "rules" && (
          <section className="mt-4 space-y-4">
            {!showRuleForm && !editingRule ? (
              <button
                type="button"
                className="btn btn-primary text-xs"
                onClick={() => setShowRuleForm(true)}
              >
                新建重复规则
              </button>
            ) : (
              <ClimbingPlanRuleForm
                existing={editingRule}
                onSuccess={() => {
                  setShowRuleForm(false);
                  setEditingRule(null);
                  refreshAll();
                }}
                onCancel={() => {
                  setShowRuleForm(false);
                  setEditingRule(null);
                }}
              />
            )}
            {rules.isLoading && <Loading />}
            {rules.data && rules.data.length > 0 && (
              <ul className="space-y-3">
                {rules.data.map((rule) => (
                  <li
                    key={rule.id}
                    className="rounded-xl border border-ink-200 bg-white p-3 text-sm"
                  >
                    <div className="font-medium text-ink-900">
                      每{rule.weekday_label}{" "}
                      {rule.time_slot_label ?? TIME_SLOT_LABELS[rule.time_slot]}
                    </div>
                    {rule.gym && (
                      <div className="text-xs text-ink-500">
                        {rule.gym.city} · {rule.gym.name}
                      </div>
                    )}
                    <div className="mt-1 text-xs text-ink-500">
                      未来 {rule.weeks_ahead} 周 ·{" "}
                      {rule.is_active ? "启用中" : "已停用"}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn text-[11px]"
                        onClick={() => {
                          setEditingRule(rule);
                          setShowRuleForm(false);
                        }}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className="text-[11px] text-red-600 hover:underline"
                        disabled={deleteRuleMut.isPending}
                        onClick={() => {
                          if (window.confirm("删除此重复规则及未来已生成的计划？")) {
                            deleteRuleMut.mutate(rule.id);
                          }
                        }}
                      >
                        删除
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
  );

  if (shell) {
    return inner;
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="flex-1">{inner}</main>
      <Footer />
    </div>
  );
}
