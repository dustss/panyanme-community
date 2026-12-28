import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { checkInAtGym, getCheckInStatus, imHereAtGym } from "../api/checkins";
import { listMyClimbingPlans } from "../api/climbingPlans";
import { describeApiFailure, isApiUnauthorized } from "../api/client";
import { useRequireAuth } from "../hooks/useRequireAuth";
import { useUserPositionForApi } from "../hooks/useUserPositionForApi";
import { planDateOffset } from "./climbingPlanConstants";
import { useRememberGymForRoutes } from "../hooks/useRememberGymForRoutes";
import { useAuth } from "../auth/AuthContext";
import { syncOnboardingAfterAction } from "../utils/onboardingSync";
import { formatDistance } from "../utils/geo";
import { isImHereDone, markImHereDone } from "../utils/imHereDone";

/** 与 backend/app/xp_config.py 同步 */
const XP_CHECK_IN_BASE = 10;
const XP_CHECK_IN_ONSITE_BONUS = 10;
const ONSITE_BONUS_RADIUS_M = 500;

interface Props {
  gymId: string;
}

export function GymCheckInButton({ gymId }: Props) {
  const qc = useQueryClient();
  const { refreshMe } = useAuth();
  const { requireAuth, redirectIfUnauthorized } = useRequireAuth();
  const rememberGymForRoutes = useRememberGymForRoutes();
  const gymRedirect = `/gyms/${encodeURIComponent(gymId)}`;
  const { position, locating, locError, refreshPosition } = useUserPositionForApi({
    auto: false,
  });
  const [proximityRequested, setProximityRequested] = useState(false);
  const statusLatitude = proximityRequested ? position?.latitude : undefined;
  const statusLongitude = proximityRequested ? position?.longitude : undefined;
  const statusCoordType = proximityRequested ? position?.coordType : undefined;

  const status = useQuery({
    queryKey: [
      "check-in-status",
      gymId,
      statusLatitude,
      statusLongitude,
      statusCoordType,
    ],
    queryFn: () =>
      getCheckInStatus(
        gymId,
        statusLatitude,
        statusLongitude,
        statusCoordType
      ),
  });

  const myPlans = useQuery({
    queryKey: ["my-climbing-plans"],
    queryFn: listMyClimbingPlans,
  });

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
      void rememberGymForRoutes(gymId).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: ["check-in-status", gymId] });
      void qc.invalidateQueries({ queryKey: ["gym-check-in-stats", gymId] });
      void qc.invalidateQueries({ queryKey: ["user-profile"] });
      void qc.invalidateQueries({ queryKey: ["user-gym-visits"] });
      void qc.invalidateQueries({ queryKey: ["user-activities"] });
      await syncOnboardingAfterAction(qc, refreshMe, data.xp_award);
    },
    onError: (err) => {
      redirectIfUnauthorized(err, gymRedirect);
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
      markImHereDone(gymId);
      void rememberGymForRoutes(gymId).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: ["check-in-status", gymId] });
      void qc.invalidateQueries({ queryKey: ["gym-check-in-stats", gymId] });
      void qc.invalidateQueries({ queryKey: ["gym-climbing-plans", gymId] });
      void qc.invalidateQueries({ queryKey: ["following-gyms-climbing-plans"] });
      void qc.invalidateQueries({ queryKey: ["my-climbing-plans"] });
      void qc.invalidateQueries({ queryKey: ["climbing-plan-timeline"] });
      void qc.invalidateQueries({ queryKey: ["user-profile"] });
      void qc.invalidateQueries({ queryKey: ["user-gym-visits"] });
      void qc.invalidateQueries({ queryKey: ["user-activities"] });
      await syncOnboardingAfterAction(qc, refreshMe, data.check_in.xp_award);
    },
    onError: (err) => {
      redirectIfUnauthorized(err, gymRedirect);
    },
  });

  const checkedIn = status.data?.checked_in_today ?? false;
  const withinBonusRange = proximityRequested
    ? status.data?.within_check_in_range ?? false
    : false;
  const withinImHere = proximityRequested
    ? status.data?.within_im_here_range ?? false
    : false;
  const distanceM = proximityRequested ? status.data?.distance_m : undefined;

  const todayPlan = myPlans.data?.find(
    (p) =>
      p.gym_id === gymId &&
      p.status === "active" &&
      p.plan_date === planDateOffset(0)
  );

  const imHereDone = isImHereDone(gymId);
  const useImHere = withinImHere && !checkedIn && !imHereDone;
  const actionPending = checkInMut.isPending || imHereMut.isPending;

  let label = useImHere || imHereDone ? "我在这儿" : "打卡";
  const disabled = checkedIn || imHereDone || actionPending;
  if (actionPending) label = "提交中…";
  else if (locating && !position && useImHere) label = "定位中…";
  else if (checkedIn && !imHereDone) label = "今日已打卡 ✓";

  return (
    <div className="rounded-xl border border-ink-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-ink-900">岩馆打卡</h2>
      <p className="mt-1 text-xs text-ink-500">
        随时可打卡（+{XP_CHECK_IN_BASE} 经验），每馆每 UTC 日一次。在岩馆{" "}
        {ONSITE_BONUS_RADIUS_M} 米内打卡另得 +{XP_CHECK_IN_ONSITE_BONUS} 经验。
        在 1 公里或驾车 5 分钟内可使用「我在这儿」，自动发布今日当前时段公开约爬。
      </p>
      {todayPlan && !checkedIn && (
        <p className="mt-2 rounded-lg border border-brand-200 bg-brand-50/50 px-3 py-2 text-xs text-brand-900">
          你今天计划来攀，到了记得打卡记录哦。
        </p>
      )}
      {locError && (
        <p className="mt-2 text-xs text-amber-700">
          {locError}，仍可远程打卡；刷新位置后到店可领额外奖励。
        </p>
      )}
      {position && distanceM != null && !checkedIn && (
        <p className="mt-2 text-xs text-ink-600">
          距馆约 {formatDistance(distanceM / 1000)}
          {withinBonusRange
            ? `，在 ${ONSITE_BONUS_RADIUS_M} 米内，打卡可得额外经验`
            : `，超出 ${ONSITE_BONUS_RADIUS_M} 米，仅基础经验`}
        </p>
      )}
      {!proximityRequested && !locating && !checkedIn && !locError && (
        <p className="mt-2 text-xs text-ink-600">
          需要到店奖励或「我在这儿」时，再刷新位置判断距离。
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-primary text-xs"
          disabled={disabled}
          onClick={() => {
            if (checkedIn || imHereDone || actionPending) return;
            if (!requireAuth(gymRedirect)) return;
            if (useImHere) {
              imHereMut.mutate();
              return;
            }
            checkInMut.mutate();
          }}
        >
          {label}
        </button>
        <button
          type="button"
          className="btn text-xs"
          disabled={locating}
          onClick={() => {
            void refreshPosition(true).then((pos) => {
              if (pos) setProximityRequested(true);
            });
          }}
        >
          {locating ? "定位中…" : "刷新位置"}
        </button>
      </div>
      {(checkInMut.isError || imHereMut.isError) &&
        !isApiUnauthorized(useImHere ? imHereMut.error : checkInMut.error) && (
        <p className="mt-2 text-xs text-red-600">
          {describeApiFailure(
            useImHere ? imHereMut.error : checkInMut.error,
            useImHere ? "操作失败" : "打卡失败",
          )}
        </p>
      )}
      {(checkInMut.isSuccess || imHereMut.isSuccess) &&
        (checkInMut.data?.created || imHereMut.data?.check_in.created) && (
        <p className="mt-2 text-xs text-emerald-700">
          {imHereMut.isSuccess && imHereMut.data.plan_created
            ? "打卡成功，已发布约爬！"
            : "打卡成功！"}
        </p>
      )}
      {(checkInMut.isSuccess || imHereMut.isSuccess) &&
        !(checkInMut.data?.created || imHereMut.data?.check_in.created) && (
        <p className="mt-2 text-xs text-ink-600">今日已在该馆打卡。</p>
      )}
    </div>
  );
}
