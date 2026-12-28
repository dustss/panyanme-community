import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { followGym, unfollowGym } from "../api/gyms";
import { describeApiFailure, isApiUnauthorized } from "../api/client";
import { useRequireAuth } from "../hooks/useRequireAuth";
import { useRememberGymForRoutes } from "../hooks/useRememberGymForRoutes";
import { useAuth } from "../auth/AuthContext";
import { syncOnboardingAfterAction } from "../utils/onboardingSync";

interface Props {
  gymId: string;
  isFollowing: boolean;
}

export function GymFollowButton({ gymId, isFollowing }: Props) {
  const qc = useQueryClient();
  const { refreshMe } = useAuth();
  const { requireAuth, redirectIfUnauthorized } = useRequireAuth();
  const rememberGymForRoutes = useRememberGymForRoutes();
  const gymRedirect = `/gyms/${encodeURIComponent(gymId)}`;

  const mut = useMutation({
    mutationFn: async () => {
      if (isFollowing) {
        if (!window.confirm("确定不再关注该岩馆？将不再接收该馆线路更新通知。")) {
          throw new Error("cancelled");
        }
        return unfollowGym(gymId);
      }
      return followGym(gymId);
    },
    onSuccess: async (data) => {
      if (!isFollowing) {
        void rememberGymForRoutes(gymId).catch(() => undefined);
        await syncOnboardingAfterAction(qc, refreshMe, data.xp_award);
      }
      void qc.invalidateQueries({ queryKey: ["gym", gymId] });
    },
    onError: (err) => {
      if (err instanceof Error && err.message === "cancelled") return;
      redirectIfUnauthorized(err, gymRedirect);
    },
  });

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        className={isFollowing ? "btn text-xs" : "btn btn-primary text-xs"}
        disabled={mut.isPending}
        onClick={() => {
          if (!requireAuth(gymRedirect)) return;
          mut.mutate();
        }}
      >
        {mut.isPending ? "处理中…" : isFollowing ? "已关注" : "关注岩馆"}
      </button>
      {mut.isError &&
        mut.error instanceof Error &&
        mut.error.message !== "cancelled" &&
        !isApiUnauthorized(mut.error) && (
          <p className="text-xs text-red-600">{describeApiFailure(mut.error, "操作失败")}</p>
        )}
    </div>
  );
}
