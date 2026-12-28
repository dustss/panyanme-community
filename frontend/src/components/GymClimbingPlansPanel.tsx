import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  createClimbingPlan,
  listGymClimbingPlans,
  listMyClimbingPlans,
  formatPlanGroupLabel,
  TIME_SLOT_LABELS,
} from "../api/climbingPlans";
import { describeApiFailure } from "../api/client";
import { Loading, ErrorBlock } from "./Loading";
import { ClimbingPlanCard } from "./ClimbingPlanCard";
import { ClimbingPlanForm, type ClimbingPlanFormPrefill } from "./ClimbingPlanForm";
import { planDateOffset } from "./climbingPlanConstants";
import { useAuth } from "../auth/AuthContext";
import type { ClimbingPlanGroup, ClimbingPlanOut } from "../types";

const GYM_PLAN_DAYS = 7;
const DUPLICATE_PLAN_MESSAGE = "你已在该时段有攀爬计划";

function planSlotKey(planDate: string, timeSlot: string): string {
  return `${planDate}:${timeSlot}`;
}

interface Props {
  gymId: string;
  gymName: string;
  onCheckInFocus?: () => void;
}

function formatDayHeading(planDate: string, isToday: boolean): string {
  const d = new Date(`${planDate}T12:00:00+08:00`);
  const weekday = d.toLocaleDateString("zh-CN", { weekday: "short", timeZone: "Asia/Shanghai" });
  const md = d.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric", timeZone: "Asia/Shanghai" });
  return `${isToday ? "今天" : weekday} · ${md}`;
}

export function GymClimbingPlansPanel({ gymId, gymName, onCheckInFocus }: Props) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [prefill, setPrefill] = useState<ClimbingPlanFormPrefill | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joiningSlot, setJoiningSlot] = useState<string | null>(null);
  const joiningRef = useRef<string | null>(null);

  const today = planDateOffset(0);

  const plans = useQuery({
    queryKey: ["gym-climbing-plans", gymId, GYM_PLAN_DAYS],
    queryFn: () => listGymClimbingPlans(gymId, GYM_PLAN_DAYS),
  });

  const myPlans = useQuery({
    queryKey: ["my-climbing-plans"],
    queryFn: listMyClimbingPlans,
    enabled: !!user,
  });

  const myTodayPlan = myPlans.data?.find(
    (p) =>
      p.gym_id === gymId &&
      p.status === "active" &&
      p.plan_date === today
  );

  const hasMyPlanAtSlot = (planDate: string, timeSlot: string) =>
    myPlans.data?.some(
      (p) =>
        p.gym_id === gymId &&
        p.status === "active" &&
        p.plan_date === planDate &&
        p.time_slot === timeSlot
    ) ?? false;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["gym-climbing-plans", gymId] });
    void qc.invalidateQueries({ queryKey: ["my-climbing-plans"] });
    void qc.invalidateQueries({ queryKey: ["climbing-plan-timeline"] });
    void qc.invalidateQueries({ queryKey: ["check-in-status", gymId] });
  };

  const quickJoinMut = useMutation({
    mutationFn: (plan: ClimbingPlanOut) =>
      createClimbingPlan({
        gym_id: gymId,
        plan_date: plan.plan_date,
        time_slot: plan.time_slot,
        visibility: "public",
      }),
    onSuccess: () => {
      setJoinError(null);
      refresh();
    },
    onError: (e) => {
      const message = describeApiFailure(e, "创建失败");
      if (message.includes(DUPLICATE_PLAN_MESSAGE)) {
        setJoinError(null);
        refresh();
        return;
      }
      setJoinError(message);
    },
  });

  const timelineDays = useMemo(() => {
    const groupsByDate = new Map<string, ClimbingPlanGroup[]>();
    for (const group of plans.data?.groups ?? []) {
      const list = groupsByDate.get(group.plan_date) ?? [];
      list.push(group);
      groupsByDate.set(group.plan_date, list);
    }
    const windowDates = new Set<string>();
    for (let i = 0; i < GYM_PLAN_DAYS; i++) {
      windowDates.add(planDateOffset(i));
    }
    return [...groupsByDate.entries()]
      .filter(([planDate]) => windowDates.has(planDate))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([planDate, groups]) => ({
        planDate,
        isToday: planDate === today,
        groups,
      }));
  }, [plans.data, today]);

  const hasAnyPlans = (plans.data?.total_plans ?? 0) > 0;

  const openJoinForm = (plan: ClimbingPlanOut) => {
    setPrefill({
      gymId,
      planDate: plan.plan_date,
      timeSlot: plan.time_slot,
    });
    setFormOpen(true);
  };

  const handleQuickJoin = (plan: ClimbingPlanOut) => {
    if (!user) {
      window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`;
      return;
    }
    if (plan.is_mine || hasMyPlanAtSlot(plan.plan_date, plan.time_slot)) return;

    const key = planSlotKey(plan.plan_date, plan.time_slot);
    if (joiningRef.current === key) return;

    joiningRef.current = key;
    setJoiningSlot(key);
    quickJoinMut.mutate(plan, {
      onSettled: () => {
        joiningRef.current = null;
        setJoiningSlot(null);
      },
    });
  };

  const userAlreadyInGroup = (group: ClimbingPlanGroup) =>
    !!user &&
    (group.plans.some((p) => p.is_mine) ||
      hasMyPlanAtSlot(group.plan_date, group.time_slot));

  const isJoiningGroup = (group: ClimbingPlanGroup) =>
    joiningSlot === planSlotKey(group.plan_date, group.time_slot);

  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink-900">近 {GYM_PLAN_DAYS} 天攀爬计划</h2>
          <p className="mt-0.5 text-xs text-ink-500">
            按天时间轴展示要来攀的岩友，同时间段可自然碰头
          </p>
        </div>
        {user ? (
          <button
            type="button"
            className="btn btn-primary text-xs"
            onClick={() => {
              setPrefill(null);
              setFormOpen((v) => !v);
            }}
          >
            {formOpen ? "收起" : "我要来攀"}
          </button>
        ) : (
          <Link
            to={`/login?redirect=${encodeURIComponent(window.location.pathname)}`}
            className="btn text-xs"
          >
            登录后发布计划
          </Link>
        )}
      </div>

      {user && myTodayPlan && (
        <div className="mt-3 rounded-lg border border-brand-200 bg-brand-50/50 px-3 py-2 text-xs text-brand-900">
          你今天计划来攀
          {myTodayPlan.time_slot_label ||
            TIME_SLOT_LABELS[myTodayPlan.time_slot] ||
            ""}
          ，到了记得
          {onCheckInFocus ? (
            <button
              type="button"
              className="mx-0.5 underline"
              onClick={onCheckInFocus}
            >
              打卡记录
            </button>
          ) : (
            "打卡记录"
          )}
          哦。
        </div>
      )}

      {formOpen && user && (
        <div className="mt-4">
          <ClimbingPlanForm
            gymId={gymId}
            gymName={gymName}
            showCityPicker={false}
            prefill={prefill}
            compact
            onSuccess={() => {
              setFormOpen(false);
              setPrefill(null);
              refresh();
            }}
            onCancel={() => {
              setFormOpen(false);
              setPrefill(null);
            }}
          />
        </div>
      )}

      {joinError && (
        <p className="mt-3 text-xs text-red-600">{joinError}</p>
      )}

      <div className="mt-4 space-y-3">
        {plans.isLoading && <Loading />}
        {plans.isError && <ErrorBlock message="加载攀爬计划失败" />}
        {!plans.isLoading && !hasAnyPlans && (
          <p className="rounded-lg border border-dashed border-ink-200 py-6 text-center text-xs text-ink-500">
            近 {GYM_PLAN_DAYS} 天暂无公开攀爬计划，来做第一个标记的人吧。
          </p>
        )}
        {timelineDays.map((day) => (
          <div
            key={day.planDate}
            className={clsx(
              "rounded-xl border p-3",
              day.isToday ? "border-brand-200 bg-brand-50/30" : "border-ink-100 bg-ink-50/20"
            )}
          >
            <h3 className="text-xs font-semibold text-ink-900">
              {formatDayHeading(day.planDate, day.isToday)}
            </h3>
            <div className="mt-2 space-y-3">
              {day.groups.map((group) => (
                  <div
                    key={`${group.plan_date}-${group.time_slot}-${group.starts_at ?? ""}`}
                    className={clsx(
                      "rounded-lg border bg-white p-2",
                      group.count >= 2 ? "border-brand-200" : "border-ink-100"
                    )}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-ink-800">
                        {TIME_SLOT_LABELS[group.time_slot] ??
                          formatPlanGroupLabel(group.plan_date, group.time_slot).split(" ").slice(-1)}
                        <span className="ml-1 font-normal text-ink-500">
                          · {group.count} 人
                        </span>
                      </span>
                      {user && !userAlreadyInGroup(group) && (
                        <button
                          type="button"
                          className="text-[11px] text-brand-700 underline disabled:opacity-50"
                          disabled={isJoiningGroup(group)}
                          onClick={() => handleQuickJoin(group.plans[0])}
                        >
                          {isJoiningGroup(group) ? "提交中…" : "+1 我也来"}
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {group.plans.map((plan) => (
                        <ClimbingPlanCard
                          key={plan.id}
                          plan={plan}
                          showShare={!!user}
                          onJoinSameSlot={
                            user &&
                            !plan.is_mine &&
                            !hasMyPlanAtSlot(plan.plan_date, plan.time_slot)
                              ? (p) => handleQuickJoin(p)
                              : undefined
                          }
                        />
                      ))}
                    </div>
                    {user && !userAlreadyInGroup(group) && (
                      <button
                        type="button"
                        className="mt-2 text-[11px] text-ink-500 underline"
                        onClick={() => openJoinForm(group.plans[0])}
                      >
                        自定义备注后再发布
                      </button>
                    )}
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
