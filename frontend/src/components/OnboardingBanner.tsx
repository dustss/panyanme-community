import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { getOnboardingStatus } from "../api/growth";
import { useAuth } from "../auth/AuthContext";
import type { OnboardingTask } from "../types";
import { OnboardingClaimButton } from "./OnboardingClaimButton";

const TASK_LINKS: Record<
  OnboardingTask["key"],
  { label: string; to: string; alt?: { label: string; to: string } }
> = {
  profile: {
    label: "去完善",
    to: "/my",
  },
  gym: {
    label: "去岩馆",
    to: "/gyms",
    alt: { label: "新建岩馆", to: "/gyms/new" },
  },
  route: {
    label: "逛线路",
    to: "/routes",
    alt: { label: "上传线路", to: "/routes/new" },
  },
  plan: {
    label: "定计划",
    to: "/plans",
  },
};

type Props = {
  /** 移动端 Tab 内嵌时传 true */
  compact?: boolean;
  onOpenGuide?: () => void;
};

export function OnboardingTasksCard({ compact = false, onOpenGuide }: Props) {
  const { user } = useAuth();
  const ob = useQuery({
    queryKey: ["onboarding"],
    queryFn: getOnboardingStatus,
    enabled: !!user && !user.onboarding_completed,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  if (!user || !ob.data || ob.data.completed) {
    return null;
  }

  const { step, total_steps, tasks, ready_to_claim } = ob.data;
  const remaining = total_steps - step;

  return (
    <section
      className={clsx(
        "rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white",
        compact ? "px-3 py-3" : "px-4 py-4",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className={clsx("font-semibold text-emerald-950", compact ? "text-sm" : "text-base")}>
            新手任务
          </h2>
          <p className={clsx("mt-0.5 text-emerald-800/80", compact ? "text-[11px]" : "text-xs")}>
            {ready_to_claim
              ? "全部完成！点击领取结束新手引导。"
              : `完成 ${total_steps} 项熟悉站点，每完成一项立刻 +10 经验`}
            {!ready_to_claim && remaining > 0 && (
              <>
                {" "}
                · 还差 <strong>{remaining}</strong> 项
              </>
            )}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-900">
          {step}/{total_steps}
        </span>
      </div>

      <ul className={clsx("space-y-2", compact ? "mt-2.5" : "mt-3")}>
        {(tasks ?? []).map((task) => {
          const links = TASK_LINKS[task.key];
          return (
            <li
              key={task.key}
              className={clsx(
                "flex items-center gap-2 rounded-xl border px-3 py-2",
                task.done
                  ? "border-emerald-200 bg-white/60 text-emerald-900"
                  : "border-emerald-100 bg-white text-ink-800",
              )}
            >
              <span
                className={clsx(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                  task.done ? "bg-emerald-600 text-white" : "border border-ink-300 text-ink-400",
                )}
                aria-hidden
              >
                {task.done ? "✓" : ""}
              </span>
              <div className="min-w-0 flex-1">
                <p className={clsx("font-medium", compact ? "text-xs" : "text-sm")}>{task.title}</p>
                <p className="text-[11px] text-ink-500">{task.description}</p>
              </div>
              {!task.done && (
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Link
                    to={links.to}
                    className="rounded-lg bg-emerald-700 px-2 py-1 text-[11px] font-medium text-white"
                  >
                    {links.label}
                  </Link>
                  {links.alt && (
                    <Link to={links.alt.to} className="text-[10px] text-emerald-800 underline">
                      {links.alt.label}
                    </Link>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {ready_to_claim && <OnboardingClaimButton compact={compact} className="mt-3" />}

      {!ready_to_claim && (onOpenGuide ? (
        <button
          type="button"
          className="mt-3 w-full text-center text-xs font-medium text-emerald-800 underline"
          onClick={onOpenGuide}
        >
          查看引导详情 →
        </button>
      ) : (
        <Link
          to="/my?onboarding=1"
          className="mt-3 block w-full text-center text-xs font-medium text-emerald-800 underline"
        >
          查看引导详情 →
        </Link>
      ))}
    </section>
  );
}

/** @deprecated 使用 OnboardingTasksCard；保留别名避免遗漏引用 */
export const OnboardingBanner = OnboardingTasksCard;
