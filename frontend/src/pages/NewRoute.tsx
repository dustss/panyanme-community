import { useCallback, useEffect, useMemo, useState } from "react";
import { consumePendingWallImage } from "../utils/pendingWallImage";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchRouteCreateQuota } from "../api/auth";
import { getGym } from "../api/gyms";
import { describeApiFailure } from "../api/client";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { RouteForm } from "../components/forms/RouteForm";
import {
  RockSamImageEditor,
  type RockSamRouteImageUrls,
} from "../components/RockSamImageEditor";
import type { HoldsColor } from "../types";
import type { HoldColorSampleOp } from "../utils/holdsColorFromImage";
import { useViewportLayout } from "../hooks/useViewportLayout";

export function NewRoute() {
  const layout = useViewportLayout();
  const routesListPath = layout === "mobile" ? "/routes" : "/";
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const gymFromUrl = (searchParams.get("gym") ?? "").trim();

  const gymPrefill = useQuery({
    queryKey: ["gym-prefill", gymFromUrl],
    queryFn: () => getGym(gymFromUrl),
    enabled: !!gymFromUrl,
    retry: false,
  });

  const prefillLocation =
    gymPrefill.data != null
      ? { city: gymPrefill.data.city, gymId: gymPrefill.data.id }
      : null;
  const [prefill, setPrefill] = useState<RockSamRouteImageUrls | null>(null);
  /** 正样本每次点击从墙图邻域采样的 RGB 列表（综合推断岩点色），换墙图/会话重置时清空 */
  const [holdColorRgbSamples, setHoldColorRgbSamples] = useState<
    [number, number, number][]
  >([]);
  /** 与 RouteForm 岩点色同步，供高亮合成在「黑」色时画白色外描边 */
  const [formHoldsColor, setFormHoldsColor] = useState<HoldsColor | null>(null);
  const [continueCreateSignal, setContinueCreateSignal] = useState(0);
  const [initialWallFile] = useState(() => consumePendingWallImage());
  const [quotaGymId, setQuotaGymId] = useState<string>(() => gymFromUrl);

  useEffect(() => {
    setQuotaGymId(gymFromUrl);
  }, [gymFromUrl]);

  const onHoldColorSample = useCallback((op: HoldColorSampleOp) => {
    setHoldColorRgbSamples((prev) => {
      switch (op.kind) {
        case "reset":
          return [];
        case "append":
          return [...prev, op.rgb].slice(-16);
        case "removeAt": {
          const i = op.index;
          if (i < 0 || i >= prev.length) return prev;
          return [...prev.slice(0, i), ...prev.slice(i + 1)];
        }
        default:
          return prev;
      }
    });
  }, []);

  const routeQuota = useQuery({
    queryKey: ["route-create-quota", quotaGymId || "__none__"],
    queryFn: () => fetchRouteCreateQuota(quotaGymId || undefined),
    staleTime: 30_000,
  });

  const quotaBanner = useMemo(() => {
    if (routeQuota.isPending || routeQuota.isError) return null;
    const d = routeQuota.data;
    const {
      used_today,
      daily_limit,
      can_create_more,
      gym_admin_month_used,
      gym_admin_month_limit,
    } = d;

    const dailyUnlimited = daily_limit == null;
    const monthTracked =
      gym_admin_month_limit != null &&
      gym_admin_month_used != null &&
      quotaGymId;

    if (!can_create_more) {
      const dailyFull = !dailyUnlimited && daily_limit != null && used_today >= daily_limit;
      const monthFull =
        monthTracked &&
        gym_admin_month_limit != null &&
        gym_admin_month_used != null &&
        gym_admin_month_used >= gym_admin_month_limit;
      if (monthFull && !dailyFull) {
        return (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <strong>本月在所选岩馆的新建线路额度已用完</strong>（岩馆管理员每{" "}
            <strong>UTC 自然月</strong> 最多 {gym_admin_month_limit} 条，本月已在该馆{" "}
            {gym_admin_month_used} 条）。请下月再试或换到其他岩馆上传。
          </p>
        );
      }
      if (dailyFull) {
        return (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <strong>今日「非所管岩馆」新建线路额度已用完</strong>（角色每日最多 {daily_limit}{" "}
            条，按 <strong>UTC</strong> 日界；计数<strong>不含</strong>今日在所管岩馆内已创建条数；今日已计{" "}
            {used_today} 条）。请明日再试、换到所管岩馆上传，或联系管理员。
          </p>
        );
      }
      return (
        <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          当前无法新建线路（配额已用尽）。请检查今日额度与在所选岩馆的月度额度。
        </p>
      );
    }

    if (dailyUnlimited) {
      if (monthTracked) {
        return (
          <div className="mt-3 space-y-1 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-700">
            <p>
              你在当前所选岩馆任<strong>岩馆管理员</strong>：在此馆新建线路<strong>不计入</strong>{" "}
              normal/uploader 的<strong>每日</strong>条数，仅受下方<strong>每 UTC 自然月</strong>额度。
            </p>
            {gym_admin_month_limit != null && gym_admin_month_used != null && (
              <p>
                本月该馆还可新建{" "}
                <strong>{Math.max(0, gym_admin_month_limit - gym_admin_month_used)}</strong> /{" "}
                {gym_admin_month_limit} 条。
              </p>
            )}
          </div>
        );
      }
      return (
        <div className="mt-3 space-y-1 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-700">
          <p>
            当前账号<strong>无每日新建线路条数上限</strong>（角色配置）。今日计入「非所管岩馆」日配额的已创建{" "}
            {used_today} 条。
          </p>
          {!quotaGymId && (
            <p className="text-ink-500">选定岩馆后，若你为该馆岩馆管理员，将显示该馆的月度新建额度。</p>
          )}
          {quotaGymId && !monthTracked && (
            <p className="text-ink-500">当前所选岩馆无岩馆管理员月度限额（或未担任该馆管理员）。</p>
          )}
        </div>
      );
    }
    const remaining = Math.max(0, (daily_limit ?? 0) - used_today);
    return (
      <div className="mt-3 space-y-1 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-700">
        <p>
          角色每日最多可新建 <strong>{daily_limit}</strong> 条（<strong>UTC</strong> 日界；计数<strong>不含</strong>
          今日在所管岩馆内已创建条数）。今日已计 <strong>{used_today}</strong> 条，还可{" "}
          <strong>{remaining}</strong> 条。
        </p>
        {monthTracked && gym_admin_month_limit != null && gym_admin_month_used != null && (
          <p className="text-ink-600">
            若改到当前所选岩馆上传：你任岩馆管理员时<strong>不占</strong>上述每日条数，该馆本月还可{" "}
            <strong>{Math.max(0, gym_admin_month_limit - gym_admin_month_used)}</strong> /{" "}
            {gym_admin_month_limit} 条（UTC 月）。
          </p>
        )}
        {!quotaGymId && (
          <p className="text-ink-500">选定岩馆后，若你为该馆岩馆管理员，将显示该馆的月度新建额度。</p>
        )}
        {quotaGymId && !monthTracked && (
          <p className="text-ink-500">当前所选岩馆下无岩馆管理员月度限额（或未担任该馆管理员）。</p>
        )}
      </div>
    );
  }, [routeQuota.data, routeQuota.isError, routeQuota.isPending, quotaGymId]);

  const quotaBlocked = !!routeQuota.data && !routeQuota.data.can_create_more;
  const quotaBlockedReason = !routeQuota.data?.can_create_more
    ? (() => {
        const d = routeQuota.data;
        if (!d) return "新建线路配额不足。";
        const dailyFull = d.daily_limit != null && d.used_today >= d.daily_limit;
        const monthFull =
          d.gym_admin_month_limit != null &&
          d.gym_admin_month_used != null &&
          d.gym_admin_month_used >= d.gym_admin_month_limit;
        if (monthFull && !dailyFull) {
          return `在所选岩馆的本月新建线路已达上限（${d.gym_admin_month_limit} 条/月，UTC），无法上传新的岩壁图。`;
        }
        if (dailyFull) {
          return `今日「非所管岩馆」新建线路已达上限（${d.daily_limit} 条/日，UTC），无法上传新的岩壁图。`;
        }
        return "新建线路配额不足，无法上传新的岩壁图。";
      })()
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6">
        <Link to={routesListPath} className="text-xs text-ink-500 hover:text-ink-900">
          {layout === "mobile" ? "← 返回线路列表" : "← 返回浏览"}
        </Link>
        <h1 className="mt-3 text-xl font-semibold">新建线路</h1>
        {routeQuota.isError && (
          <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {describeApiFailure(routeQuota.error, "无法加载新建线路配额")}
          </p>
        )}
        {quotaBanner}

        <div className="mt-6 space-y-8">
          <RockSamImageEditor
            onRockSamMainImageUploaded={setPrefill}
            onHoldColorSample={onHoldColorSample}
            holdsColor={formHoldsColor}
            wallImagePickerBlocked={quotaBlocked}
            wallImagePickerBlockedReason={quotaBlockedReason}
            resetSelectionSignal={continueCreateSignal}
            initialWallFile={initialWallFile}
          />
          <section className="rounded-2xl border border-ink-200 bg-white p-4 md:p-6">
            <h2 className="mb-4 text-sm font-semibold text-ink-900">线路信息</h2>
            <RouteForm
              prefillImages={prefill}
              prefillLocation={prefillLocation}
              hideMainImageUpload
              holdColorRgbSamples={holdColorRgbSamples}
              onHoldsColorChange={setFormHoldsColor}
              onGymIdChange={setQuotaGymId}
              routeCreateQuotaBlocked={quotaBlocked}
              cancelTo={routesListPath}
              onCreateAnother={() => {
                setPrefill(null);
                setHoldColorRgbSamples([]);
                setFormHoldsColor(null);
                setContinueCreateSignal((n) => n + 1);
              }}
              onPostRouteCreate={() => {
                void qc.invalidateQueries({ queryKey: ["route-create-quota"] });
              }}
            />
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
}
