import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import type { GymMapPin } from "../types";

interface Props {
  open: boolean;
  gym: GymMapPin | null;
  anchorX: number;
  anchorY: number;
  containerWidth: number;
  containerHeight: number;
  isFollowing: boolean;
  onClose: () => void;
  onNavigate: (gym: GymMapPin) => void;
}

const POPOVER_GAP_PX = 10;
const VIEWPORT_PAD_PX = 8;

function refreshGymActionQueries(qc: ReturnType<typeof useQueryClient>, gymId: string) {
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
}

export function GymMapPinActionSheet({
  open,
  gym,
  anchorX,
  anchorY,
  containerWidth,
  containerHeight,
  isFollowing,
  onClose,
  onNavigate,
}: Props) {
  const gymId = gym?.id ?? "";
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverSize, setPopoverSize] = useState({ w: 240, h: 88 });
  const { refreshMe } = useAuth();
  const { requireAuth, redirectIfUnauthorized } = useRequireAuth();
  const rememberGymForRoutes = useRememberGymForRoutes();
  const qc = useQueryClient();
  const [checkedInOverride, setCheckedInOverride] = useState<boolean | null>(null);
  const [imHereDoneOverride, setImHereDoneOverride] = useState<boolean | null>(null);
  const { position, refreshPosition } = useUserPositionForApi({ auto: false });

  useEffect(() => {
    if (!open) {
      setCheckedInOverride(null);
      setImHereDoneOverride(null);
    }
  }, [open, gymId]);

  useLayoutEffect(() => {
    if (!open || !popoverRef.current) return;
    const { offsetWidth, offsetHeight } = popoverRef.current;
    if (offsetWidth > 0 && offsetHeight > 0) {
      setPopoverSize({ w: offsetWidth, h: offsetHeight });
    }
  }, [open, gymId, isFollowing]);

  const passCoords = position?.latitude != null && position?.longitude != null;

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
    enabled: open && !!gymId,
  });

  const checkedIn = checkedInOverride ?? status.data?.checked_in_today ?? false;
  const imHereDone = imHereDoneOverride ?? (gymId ? isImHereDone(gymId) : false);

  const withinImHere = useMemo(() => {
    if (status.data?.within_im_here_range) return true;
    return isWithinImHereRange({
      distanceM: status.data?.distance_m,
      drivingDurationS: null,
    });
  }, [status.data]);

  const useImHere = withinImHere && !checkedIn && !imHereDone;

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
      refreshGymActionQueries(qc, gymId);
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
      refreshGymActionQueries(qc, gymId);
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
      refreshGymActionQueries(qc, gymId);
    },
    onError: (err) => {
      if (err instanceof Error && err.message === "cancelled") return;
      redirectIfUnauthorized(err);
    },
  });

  const actionPending = checkInMut.isPending || imHereMut.isPending || followMut.isPending;

  let followLabel = isFollowing ? "已关注" : "关注";
  if (followMut.isPending) followLabel = "…";

  let checkInLabel = useImHere || imHereDone ? "我在这儿" : "打卡";
  if (checkInMut.isPending || imHereMut.isPending) checkInLabel = "…";
  else if (checkedIn && !imHereDone) checkInLabel = "已打卡";

  const checkInDisabled = checkedIn || imHereDone || actionPending;
  const primaryActionError = useImHere ? imHereMut.error : checkInMut.error;

  const handleCheckIn = () => {
    if (checkInDisabled) return;
    if (!requireAuth()) return;
    if (useImHere) {
      imHereMut.mutate();
      return;
    }
    checkInMut.mutate();
  };

  const handleFollow = () => {
    if (!requireAuth()) return;
    followMut.mutate();
  };

  const handleNavigate = () => {
    if (!gym) return;
    onNavigate(gym);
    onClose();
  };

  const placement = useMemo(() => {
    const halfW = popoverSize.w / 2;
    const minLeft = VIEWPORT_PAD_PX + halfW;
    const maxLeft = Math.max(minLeft, containerWidth - VIEWPORT_PAD_PX - halfW);
    const left = Math.min(maxLeft, Math.max(minLeft, anchorX));

    const spaceAbove = anchorY - VIEWPORT_PAD_PX;
    const spaceBelow = containerHeight - anchorY - VIEWPORT_PAD_PX;
    const showAbove =
      spaceAbove >= popoverSize.h + POPOVER_GAP_PX ||
      spaceAbove >= spaceBelow;

    const top = showAbove
      ? anchorY - POPOVER_GAP_PX
      : anchorY + POPOVER_GAP_PX;
    const transform = showAbove ? "translate(-50%, -100%)" : "translate(-50%, 0)";

    return { left, top, transform };
  }, [anchorX, anchorY, containerHeight, containerWidth, popoverSize.h, popoverSize.w]);

  const actionBtnClass =
    "flex min-h-[36px] min-w-[52px] flex-1 items-center justify-center rounded-lg border px-2 py-1.5 text-xs font-medium disabled:opacity-50";

  if (!open || !gym) return null;

  return (
    <div
      ref={popoverRef}
      className="pointer-events-auto absolute z-30 w-max max-w-[min(280px,calc(100%-16px))] rounded-xl border border-ink-200/90 bg-white/95 p-2 shadow-lg backdrop-blur-sm"
      style={{
        left: placement.left,
        top: placement.top,
        transform: placement.transform,
      }}
      role="dialog"
      aria-label={`${gym.name} 快捷操作`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <p className="mb-1.5 max-w-[240px] truncate px-1 text-[11px] font-medium text-ink-700">
        {gym.name}
      </p>
      <div className="flex gap-1.5">
        <button
          type="button"
          className={clsx(
            actionBtnClass,
            isFollowing
              ? "border-ink-200 bg-ink-50 text-ink-700"
              : "border-ink-900 bg-ink-900 text-white"
          )}
          disabled={followMut.isPending}
          onClick={handleFollow}
        >
          {followLabel}
        </button>
        <button
          type="button"
          className={clsx(
            actionBtnClass,
            imHereDone || useImHere
              ? imHereDone
                ? "border-emerald-600/60 bg-emerald-50 text-emerald-800"
                : "border-emerald-600 bg-emerald-600 text-white"
              : checkedIn
                ? "border-ink-200 bg-ink-50 text-ink-500"
                : "border-brand-300 bg-brand-50 text-brand-800"
          )}
          disabled={checkInDisabled}
          onClick={handleCheckIn}
        >
          {checkInLabel}
        </button>
        <button
          type="button"
          className={clsx(actionBtnClass, "border-ink-300 bg-white text-ink-800")}
          disabled={actionPending}
          onClick={handleNavigate}
        >
          导航
        </button>
      </div>
      {primaryActionError && !isApiUnauthorized(primaryActionError) && (
        <p className="mt-1.5 max-w-[240px] text-center text-[10px] text-red-600">
          {describeApiFailure(primaryActionError, useImHere ? "操作失败" : "打卡失败")}
        </p>
      )}
      {followMut.isError &&
        followMut.error instanceof Error &&
        followMut.error.message !== "cancelled" &&
        !isApiUnauthorized(followMut.error) && (
          <p className="mt-1.5 max-w-[240px] text-center text-[10px] text-red-600">
            {describeApiFailure(followMut.error, "操作失败")}
          </p>
        )}
    </div>
  );
}
