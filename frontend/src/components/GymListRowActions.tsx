import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { checkInAtGym, getCheckInStatus, imHereAtGym } from "../api/checkins";
import { followGym, unfollowGym } from "../api/gyms";
import { describeApiFailure, isApiUnauthorized } from "../api/client";
import { useRequireAuth } from "../hooks/useRequireAuth";
import { useAuth } from "../auth/AuthContext";
import { syncOnboardingAfterAction } from "../utils/onboardingSync";
import { useRememberGymForRoutes } from "../hooks/useRememberGymForRoutes";
import { useUserPositionForApi } from "../hooks/useUserPositionForApi";
import { isImHereDone, markImHereDone } from "../utils/imHereDone";
import { isWithinImHereRange } from "../utils/imHereRange";

interface Props {
  gymId: string;
  checkedInToday?: boolean;
  checkedInStatusKnown?: boolean;
  isFollowing: boolean;
  /** 附近列表下发的直线距离 / 驾车耗时 */
  distanceM?: number | null;
  drivingDurationS?: number | null;
  withinImHereRangeHint?: boolean;
  /** 附近岩馆列表驾车算路未完成时，勿带坐标请求 check-in-status（避免抢 10s 限流） */
  deferDrivingProximity?: boolean;
  /** 列表里只有最近的一个岩馆允许展示「我在这儿」动作 */
  allowImHereAction?: boolean;
}

export function GymListRowActions({
  gymId,
  checkedInToday = false,
  checkedInStatusKnown = false,
  isFollowing,
  distanceM,
  drivingDurationS,
  withinImHereRangeHint,
  deferDrivingProximity = false,
  allowImHereAction = true,
}: Props) {
  const { user, requireAuth, redirectIfUnauthorized } = useRequireAuth();
  const { refreshMe } = useAuth();
  const rememberGymForRoutes = useRememberGymForRoutes();
  const qc = useQueryClient();
  const [checkedInOverride, setCheckedInOverride] = useState<boolean | null>(null);
  const [imHereDoneOverride, setImHereDoneOverride] = useState<boolean | null>(null);
  const { position, refreshPosition } = useUserPositionForApi({ auto: false });

  const hasListProximity =
    distanceM != null ||
    drivingDurationS != null ||
    withinImHereRangeHint != null;
  const passCoords =
    allowImHereAction &&
    !deferDrivingProximity &&
    !hasListProximity &&
    position?.latitude != null &&
    position?.longitude != null;
  const shouldFetchStatus = !!user && (!checkedInStatusKnown || passCoords);

  const status = useQuery({
    queryKey: [
      "check-in-status",
      gymId,
      passCoords ? position?.latitude : null,
      passCoords ? position?.longitude : null,
      passCoords ? position?.coordType : null,
    ],
    queryFn: () =>
      getCheckInStatus(
        gymId,
        passCoords ? position!.latitude : undefined,
        passCoords ? position!.longitude : undefined,
        passCoords ? position!.coordType : undefined
      ),
    enabled: shouldFetchStatus,
  });

  const checkedIn =
    checkedInOverride ??
    (checkedInStatusKnown ? checkedInToday : status.data?.checked_in_today ?? checkedInToday);

  useEffect(() => {
    setCheckedInOverride(null);
    setImHereDoneOverride(null);
  }, [checkedInToday, gymId]);

  const imHereDone = imHereDoneOverride ?? isImHereDone(gymId);

  const withinImHere = useMemo(() => {
    if (!allowImHereAction) return false;
    if (withinImHereRangeHint) return true;
    if (status.data?.within_im_here_range) return true;
    return isWithinImHereRange({
      distanceM: status.data?.distance_m ?? distanceM,
      drivingDurationS,
    });
  }, [allowImHereAction, withinImHereRangeHint, status.data, distanceM, drivingDurationS]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["nearby-gyms"] });
    void qc.invalidateQueries({ queryKey: ["favorite-gyms"] });
    void qc.invalidateQueries({ queryKey: ["check-in-status", gymId] });
    void qc.invalidateQueries({ queryKey: ["gym", gymId] });
    void qc.invalidateQueries({ queryKey: ["gym-climbing-plans", gymId] });
    void qc.invalidateQueries({ queryKey: ["following-gyms-climbing-plans"] });
    void qc.invalidateQueries({ queryKey: ["climbing-plan-timeline"] });
    void qc.invalidateQueries({ queryKey: ["my-climbing-plans"] });
    void qc.invalidateQueries({ queryKey: ["following-feed"] });
    void qc.invalidateQueries({ queryKey: ["user-profile"] });
    void qc.invalidateQueries({ queryKey: ["user-gym-visits"] });
  };

  const checkInMut = useMutation({
    mutationFn: async () => {
      if (position) {
        return checkInAtGym(
          gymId,
          position.latitude,
          position.longitude,
          position.coordType
        );
      }
      return checkInAtGym(gymId);
    },
    onSuccess: async (data) => {
      setCheckedInOverride(true);
      void rememberGymForRoutes(gymId).catch(() => undefined);
      refresh();
      await syncOnboardingAfterAction(qc, refreshMe, data.xp_award);
    },
    onError: (err) => {
      redirectIfUnauthorized(err);
    },
  });

  const imHereMut = useMutation({
    mutationFn: async () => {
      let pos = position;
      if (!pos) {
        pos = await refreshPosition(true);
      }
      if (!pos) throw new Error("无法获取当前位置");
      return imHereAtGym(gymId, pos.latitude, pos.longitude, pos.coordType);
    },
    onSuccess: async (data) => {
      setImHereDoneOverride(true);
      markImHereDone(gymId);
      void rememberGymForRoutes(gymId).catch(() => undefined);
      refresh();
      await syncOnboardingAfterAction(qc, refreshMe, data.check_in.xp_award);
    },
    onError: (err) => {
      redirectIfUnauthorized(err);
    },
  });

  const followMut = useMutation({
    mutationFn: async () => {
      if (isFollowing) {
        if (!window.confirm("确定不再关注该岩馆？")) {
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
      refresh();
    },
    onError: (err) => {
      if (err instanceof Error && err.message === "cancelled") return;
      redirectIfUnauthorized(err);
    },
  });

  const actionPending = checkInMut.isPending || imHereMut.isPending;
  const useImHere = withinImHere && !checkedIn && !imHereDone;

  const checkInDisabled = checkedIn || imHereDone || actionPending;
  let checkInLabel = useImHere || imHereDone ? "我在这儿" : "打卡";
  if (actionPending) checkInLabel = "…";
  else if (checkedIn && !imHereDone) checkInLabel = "已打卡";

  let followLabel = isFollowing ? "已关注" : "关注";
  if (followMut.isPending) followLabel = "…";

  const actionClass =
    "rounded-lg border px-2.5 py-1 text-[11px] font-medium disabled:opacity-50";

  const primaryActionError = useImHere ? imHereMut.error : checkInMut.error;

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <div className="flex gap-1.5">
        <button
          type="button"
          className={clsx(
            actionClass,
            imHereDone || useImHere
              ? imHereDone
                ? "border-emerald-600/60 bg-emerald-50 text-emerald-800"
                : "border-emerald-600 bg-emerald-600 text-white"
              : checkedIn
                ? "border-ink-200 bg-ink-50 text-ink-500"
                : "border-brand-300 bg-brand-50 text-brand-800",
          )}
          disabled={checkInDisabled}
          onClick={() => {
            if (checkInDisabled) return;
            if (!requireAuth()) return;
            if (useImHere) {
              imHereMut.mutate();
              return;
            }
            checkInMut.mutate();
          }}
        >
          {checkInLabel}
        </button>
        <button
          type="button"
          className={clsx(
            actionClass,
            isFollowing
              ? "border-ink-200 bg-ink-50 text-ink-700"
              : "border-ink-900 bg-ink-900 text-white",
          )}
          disabled={followMut.isPending}
          onClick={() => {
            if (!requireAuth()) return;
            followMut.mutate();
          }}
        >
          {followLabel}
        </button>
      </div>
      {primaryActionError && !isApiUnauthorized(primaryActionError) && (
        <p className="max-w-[9rem] text-right text-[10px] text-red-600">
          {describeApiFailure(primaryActionError, useImHere ? "操作失败" : "打卡失败")}
        </p>
      )}
      {followMut.isError &&
        followMut.error instanceof Error &&
        followMut.error.message !== "cancelled" &&
        !isApiUnauthorized(followMut.error) && (
          <p className="max-w-[9rem] text-right text-[10px] text-red-600">
            {describeApiFailure(followMut.error, "操作失败")}
          </p>
        )}
    </div>
  );
}
