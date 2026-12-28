import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { advanceOnboarding, getOnboardingStatus } from "../api/growth";
import { describeApiFailure } from "../api/client";
import type { OnboardingTask } from "../types";
import { OnboardingClaimButton } from "./OnboardingClaimButton";
import { syncOnboardingAfterAction } from "../utils/onboardingSync";
import { useAuth } from "../auth/AuthContext";

const TASK_LINKS: Record<OnboardingTask["key"], { label: string; to: string }> = {
  profile: { label: "去完善", to: "/my" },
  gym: { label: "去岩馆", to: "/gyms" },
  route: { label: "逛线路", to: "/routes" },
  plan: { label: "定计划", to: "/plans" },
};

const TASK_HINTS: Record<string, string[]> = {
  profile: ["点击头像上传照片", "点击昵称修改显示名", "在资料里补充个人简介"],
  gym: ["在岩馆页点击「关注」", "到馆后 500m 内打卡", "找不到？可以新建一座岩馆"],
  route: ["打开线路详情标记「完攀」或点 Try", "也可以上传你拍的线路照片"],
  plan: ["在「计划」Tab 创建单次约爬", "选好岩馆与日期即可"],
};

export function OnboardingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, refreshMe } = useAuth();
  const qc = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  const ob = useQuery({
    queryKey: ["onboarding"],
    queryFn: getOnboardingStatus,
    enabled: open && !!user,
  });

  const mut = useMutation({
    mutationFn: (body: { action: string; gym_id?: string; route_id?: string }) =>
      advanceOnboarding(body),
    onMutate: () => setActionError(null),
    onSuccess: async (res) => {
      await syncOnboardingAfterAction(qc, refreshMe, res.xp_award, {
        status: res.status,
      });
      if (res.status.completed) onClose();
    },
    onError: (err) => {
      setActionError(describeApiFailure(err, "操作失败，请稍后重试"));
    },
  });

  useEffect(() => {
    if (open && ob.data?.completed) onClose();
  }, [open, ob.data?.completed, onClose]);

  if (!open || !user) return null;

  if (ob.isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 md:items-center">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
          <h2 className="text-lg font-semibold">正在加载新手引导…</h2>
          <p className="mt-2 text-sm text-ink-500">马上就好。</p>
        </div>
      </div>
    );
  }

  if (ob.isError) {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 md:items-center">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
          <h2 className="text-lg font-semibold">新手引导暂时无法打开</h2>
          <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {describeApiFailure(ob.error, "加载新手引导失败")}
          </p>
          <button type="button" className="mt-4 w-full text-xs text-ink-500 underline" onClick={onClose}>
            稍后再说
          </button>
        </div>
      </div>
    );
  }

  if (!ob.data || ob.data.completed) return null;

  const tasks = ob.data.tasks ?? [];
  const readyToClaim = ob.data.ready_to_claim;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 md:items-center">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">欢迎，{user.nickname}！</h2>
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">
            {ob.data.step}/{ob.data.total_steps}
          </span>
        </div>
        <p className="mt-1 text-sm text-ink-500">
          完成下面 {ob.data.total_steps} 项新手任务；每完成一项立刻获得经验，全部完成后结束引导。
        </p>

        <ul className="mt-4 space-y-3">
          {tasks.map((task) => (
            <li
              key={task.key}
              className={clsx(
                "rounded-xl border px-3 py-3 text-sm",
                task.done ? "border-emerald-200 bg-emerald-50/50" : "border-ink-200 bg-ink-50/50",
              )}
            >
              <div className="flex items-start gap-2">
                <span
                  className={clsx(
                    "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                    task.done ? "bg-emerald-600 text-white" : "border border-ink-300 text-ink-400",
                  )}
                >
                  {task.done ? "✓" : ""}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink-900">{task.title}</p>
                  <p className="text-xs text-ink-500">{task.description}</p>
                  <ul className="mt-1.5 list-inside list-disc text-xs text-ink-600">
                    {(TASK_HINTS[task.key] ?? []).map((hint) => (
                      <li key={hint}>{hint}</li>
                    ))}
                  </ul>
                  {!task.done && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Link
                        to={TASK_LINKS[task.key].to}
                        className="rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white"
                        onClick={() => onClose()}
                      >
                        {TASK_LINKS[task.key].label}
                      </Link>
                      {task.key === "route" && ob.data.suggested_route_id && (
                        <Link
                          to={`/routes/${ob.data.suggested_route_id}`}
                          className="text-xs font-medium text-emerald-800 underline"
                          onClick={() => onClose()}
                        >
                          推荐新手线路
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>

        {readyToClaim && <OnboardingClaimButton onClaimed={onClose} />}

        {actionError && (
          <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {actionError}
          </p>
        )}

        <button type="button" className="mt-4 w-full text-xs text-ink-500 underline" onClick={onClose}>
          稍后再说
        </button>
        <button
          type="button"
          className="mt-2 w-full text-xs text-ink-400"
          onClick={() => mut.mutate({ action: "skip" })}
        >
          跳过引导
        </button>
      </div>
    </div>
  );
}
