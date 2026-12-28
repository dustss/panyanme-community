import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { advanceOnboarding } from "../api/growth";
import { describeApiFailure } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { syncOnboardingAfterAction } from "../utils/onboardingSync";

/** 新手引导四项完成后，手动结束引导。 */
export function OnboardingClaimButton({
  compact = false,
  className,
  onClaimed,
}: {
  compact?: boolean;
  className?: string;
  onClaimed?: () => void;
}) {
  const { refreshMe } = useAuth();
  const qc = useQueryClient();

  const claim = useMutation({
    mutationFn: () => advanceOnboarding({ action: "finish" }),
    onSuccess: async (res) => {
      await syncOnboardingAfterAction(qc, refreshMe, res.xp_award, {
        status: res.status,
      });
      onClaimed?.();
    },
  });

  return (
    <div
      className={clsx(
        "rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white",
        compact ? "px-3 py-3" : "px-4 py-4",
        className,
      )}
    >
      <p className={clsx("font-semibold text-amber-950", compact ? "text-sm" : "text-base")}>
        新手任务已全部完成！
      </p>
      <p className={clsx("mt-1 text-amber-900/80", compact ? "text-[11px]" : "text-xs")}>
        点击结束引导，开始自由探索站点。
      </p>
      <button
        type="button"
        className={clsx(
          "btn btn-primary w-full bg-amber-600 hover:bg-amber-700",
          compact ? "mt-2.5 text-xs" : "mt-3",
        )}
        disabled={claim.isPending}
        onClick={() => claim.mutate()}
      >
        {claim.isPending ? "处理中…" : "完成新手引导"}
      </button>
      {claim.isError && (
        <p className="mt-2 text-xs text-red-600">
          {describeApiFailure(claim.error, "领取失败，请稍后重试")}
        </p>
      )}
    </div>
  );
}
