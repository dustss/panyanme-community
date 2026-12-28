import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import {
  BaiduPlaceLocationSearch,
  type PlaceLocationPick,
  type SelectedPlaceDisplay,
} from "../components/BaiduPlaceLocationSearch";
import { GymViewModeToggle, type GymViewMode } from "../components/GymViewModeToggle";
import { useAuth } from "../auth/AuthContext";
import { listNearbyGyms } from "../api/checkins";
import { listFavoriteGyms } from "../api/growth";
import { describeApiFailure, type ApiError } from "../api/client";
import {
  readCachedUserPosition,
  readCachedUserPositionForApi,
  requestUserPosition,
  requestUserPositionForApi,
} from "../utils/geo";
import {
  getNearbyDrivingCooldownRemainingMs,
  readNearbyDrivingCacheEntryForPlace,
  secondsUntilNearbyDrivingReady,
} from "../utils/nearbyDrivingCooldown";
import { GymNearbyListItem } from "../components/GymNearbyListItem";
import type { NearbyGymItem } from "../types";
import { resolveBaiduMapAk } from "../utils/resolveBaiduMapAk";
import { resolvePlaceLabelFromGps } from "../utils/baiduReverseGeocode";
import { readInitialGymsViewMode, writeGymsViewMode } from "../utils/gymsViewMode";
import { isClimbingMapEntry } from "../utils/locationPolicy";

const NearbyGymsMapView = lazy(() =>
  import("../components/NearbyGymsMapView").then((m) => ({ default: m.NearbyGymsMapView })),
);

type UserCoordType = "wgs84" | "bd09ll";

interface UserPlace {
  keyword: string;
  label: string;
  lat: number;
  lon: number;
  coordType: UserCoordType;
  locationSource: "gps" | "manual";
}


/** 合并 Strict Mode 双挂载时的并发 GPS 逆地理，避免两次 setPlace 触发重复算路 */
const fillGpsPlaceInflight = new Map<string, Promise<UserPlace>>();

async function resolveGpsUserPlace(
  baiduAk: string | null,
  lat: number,
  lon: number,
  coordType: UserCoordType
): Promise<UserPlace> {
  const key = `${lat},${lon},${coordType}`;
  const existing = fillGpsPlaceInflight.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<UserPlace> => {
    if (baiduAk) {
      try {
        const resolved = await resolvePlaceLabelFromGps(baiduAk, lat, lon, coordType);
        if (resolved) {
          return {
            keyword: resolved.keyword,
            label: resolved.label,
            lat,
            lon,
            coordType,
            locationSource: "gps",
          };
        }
      } catch {
        /* 逆地理失败则用坐标兜底 */
      }
    }
    const fallback = gpsFallbackLabel(lat, lon, coordType);
    return { ...fallback, coordType };
  })().finally(() => {
    if (fillGpsPlaceInflight.get(key) === promise) {
      fillGpsPlaceInflight.delete(key);
    }
  });
  fillGpsPlaceInflight.set(key, promise);
  return promise;
}

function gpsFallbackLabel(
  lat: number,
  lon: number,
  coordType: UserCoordType = "wgs84"
): UserPlace {
  return {
    keyword: "当前位置",
    label: `GPS（${lat.toFixed(5)}°, ${lon.toFixed(5)}°）`,
    lat,
    lon,
    coordType,
    locationSource: "gps",
  };
}

export function NearbyGyms({ shell = false }: { shell?: boolean }) {
  const { user } = useAuth();
  const baiduAk = useMemo(() => resolveBaiduMapAk(), []);
  const [viewMode, setViewMode] = useState<GymViewMode>(() => readInitialGymsViewMode());
  const [place, setPlace] = useState<UserPlace | null>(null);
  const [draftKeyword, setDraftKeyword] = useState("");
  const [placeRevision, setPlaceRevision] = useState(0);
  const [locError, setLocError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const mapEntryLocatedRef = useRef(false);
  const [cooldownTick, setCooldownTick] = useState(0);

  const handleViewModeChange = useCallback((mode: GymViewMode) => {
    setViewMode(mode);
    writeGymsViewMode(mode);
  }, []);

  const drivingCooldownSec = useMemo(() => {
    void cooldownTick;
    return secondsUntilNearbyDrivingReady();
  }, [cooldownTick]);

  const hasDrivingCacheForPlace = useMemo(() => {
    void cooldownTick;
    if (!place) return false;
    return (
      readNearbyDrivingCacheEntryForPlace(
        place.lat,
        place.lon,
        place.coordType,
        place.keyword,
        place.locationSource
      ) != null
    );
  }, [
    cooldownTick,
    place?.coordType,
    place?.keyword,
    place?.lat,
    place?.locationSource,
    place?.lon,
    placeRevision,
  ]);

  const useDistanceFallbackForCooldown =
    place != null && drivingCooldownSec > 0 && !hasDrivingCacheForPlace;
  const nearbySort: "driving" | "distance" = useDistanceFallbackForCooldown
    ? "distance"
    : "driving";

  useEffect(() => {
    if (getNearbyDrivingCooldownRemainingMs() <= 0) return;
    const id = window.setInterval(() => setCooldownTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [cooldownTick, place?.lat, place?.lon, place?.coordType]);

  const fillGpsPlace = useCallback(
    async (lat: number, lon: number, coordType: UserCoordType) => {
      const resolved = await resolveGpsUserPlace(
        viewMode === "map" ? null : baiduAk,
        lat,
        lon,
        coordType
      );
      setDraftKeyword(resolved.keyword);
      setPlace(resolved);
    },
    [baiduAk, viewMode]
  );

  const locate = useCallback(
    async (force = false) => {
      if (!force) {
        const cached =
          viewMode === "map"
            ? readCachedUserPosition()
            : readCachedUserPositionForApi();
        if (cached) {
          setLocating(true);
          setLocError(null);
          try {
            const coordType: UserCoordType =
              "coordType" in cached &&
              (cached.coordType === "wgs84" || cached.coordType === "bd09ll")
                ? cached.coordType
                : "wgs84";
            await fillGpsPlace(
              cached.latitude,
              cached.longitude,
              coordType
            );
          } finally {
            setLocating(false);
          }
          return;
        }
      }
      setLocating(true);
      setLocError(null);
      if (!navigator.geolocation) {
        setLocError("当前设备不支持定位");
        setLocating(false);
        return;
      }
      try {
        if (viewMode === "map") {
          const pos = await requestUserPosition({ force, userInitiated: true });
          await fillGpsPlace(pos.latitude, pos.longitude, "wgs84");
        } else {
          const pos = await requestUserPositionForApi({ force, baiduAk, userInitiated: true });
          await fillGpsPlace(pos.latitude, pos.longitude, pos.coordType);
        }
      } catch (error) {
        setLocError(error instanceof Error ? error.message : "无法获取当前位置，请重试");
      } finally {
        setLocating(false);
      }
    },
    [baiduAk, fillGpsPlace, viewMode]
  );

  const onPlacePick = useCallback((pick: PlaceLocationPick) => {
    const nextPlace: UserPlace = {
      keyword: pick.keyword,
      label: pick.label,
      lat: pick.latitude,
      lon: pick.longitude,
      coordType: "bd09ll",
      locationSource: "manual",
    };
    const changed =
      !place ||
      place.keyword !== nextPlace.keyword ||
      place.locationSource !== nextPlace.locationSource ||
      Math.abs(place.lat - nextPlace.lat) > 0.000001 ||
      Math.abs(place.lon - nextPlace.lon) > 0.000001 ||
      place.coordType !== nextPlace.coordType;
    setDraftKeyword(pick.keyword);
    setPlace(nextPlace);
    if (changed) {
      setPlaceRevision((n) => n + 1);
    }
    setLocError(null);
  }, [place]);

  useEffect(() => {
    if (viewMode !== "map") {
      mapEntryLocatedRef.current = false;
      return;
    }
    // Opening the hall's map is the only automatic opt-in. Ordinary page mounts,
    // including the climbing site's default gym tab, remain location-free.
    if (!isClimbingMapEntry() || mapEntryLocatedRef.current) return;
    mapEntryLocatedRef.current = true;
    void locate(true);
  }, [viewMode, locate]);

  const selectedLocation: SelectedPlaceDisplay | null = place
    ? {
        label: place.label,
        source: place.coordType === "wgs84" ? "gps" : "manual",
      }
    : null;

  const nearby = useQuery({
    queryKey: [
      "nearby-gyms",
      place?.lat,
      place?.lon,
      place?.coordType,
      place?.locationSource,
      nearbySort,
      placeRevision,
    ],
    queryFn: () =>
      listNearbyGyms(place!.lat, place!.lon, {
        sort: nearbySort,
        radiusM: nearbySort === "distance" ? 15_000 : undefined,
        maxDrivingDurationS: 3600,
        coordType: place!.coordType,
        locationSource: place!.locationSource,
        recalculate:
          nearbySort === "driving" &&
          place!.locationSource === "manual" &&
          !hasDrivingCacheForPlace,
        placeLabel: { keyword: place!.keyword, label: place!.label },
      }),
    enabled: viewMode === "list" && place != null,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
    retry: (failureCount, error) => {
      const status = (error as unknown as ApiError | null)?.status;
      if (status === 429) return false;
      return failureCount < 1;
    },
  });

  const displayNearby = nearby.data ?? null;
  const showListLoading = nearby.isLoading && !displayNearby;

  const nearbyRateLimitRetrySec = useMemo(() => {
    if (displayNearby?.rateLimitRetrySec != null) {
      return displayNearby.rateLimitRetrySec;
    }
    if (!nearby.isError) return undefined;
    const err = nearby.error as unknown as ApiError;
    if (err?.status === 429) {
      return err.retryAfterSec ?? 10;
    }
    return undefined;
  }, [displayNearby?.rateLimitRetrySec, nearby.isError, nearby.error]);

  const favoriteGyms = useQuery({
    queryKey: ["favorite-gyms"],
    queryFn: listFavoriteGyms,
    enabled: !!user && viewMode === "list",
    staleTime: 30_000,
  });

  const followedGymIds = useMemo(() => {
    return new Set((favoriteGyms.data ?? []).map((g) => g.id));
  }, [favoriteGyms.data]);

  const nearbyByGymId = useMemo(() => {
    const map = new Map<string, NearbyGymItem>();
    for (const item of displayNearby?.items ?? []) {
      map.set(item.gym.id, item);
    }
    return map;
  }, [displayNearby]);

  const followedGyms = favoriteGyms.data ?? [];
  const nearestNearbyGymId = useMemo(() => {
    const items = displayNearby?.items ?? [];
    let nearest: NearbyGymItem | null = null;
    for (const item of items) {
      if (nearest == null || item.distance_m < nearest.distance_m) {
        nearest = item;
      }
    }
    return nearest?.gym.id ?? null;
  }, [displayNearby?.items]);
  const nearbyOthers = useMemo(() => {
    return (displayNearby?.items ?? []).filter((item) => !followedGymIds.has(item.gym.id));
  }, [displayNearby, followedGymIds]);

  const nearbyIsRateLimited =
    nearby.isError &&
    (nearby.error as unknown as ApiError | null)?.status === 429;
  const deferRowDrivingProximity =
    (nearby.isFetching && !displayNearby) || nearbyIsRateLimited;

  const mapUserPlace = useMemo(() => {
    if (!place) return null;
    return {
      lat: place.lat,
      lon: place.lon,
      coordType: place.coordType,
    };
  }, [place]);

  if (viewMode === "map") {
    const mapView = (
      <Suspense
        fallback={
          <div className="flex min-h-[50vh] items-center justify-center">
            <Loading label="地图加载中…" />
          </div>
        }
      >
        <NearbyGymsMapView
          shell={shell}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          userPlace={mapUserPlace}
          onRecenter={() => void locate(true)}
          locating={locating}
          locError={locError}
          isLoggedIn={!!user}
          loginHref="/my?auth=1"
        />
      </Suspense>
    );
    if (shell) {
      return mapView;
    }
    return (
      <div className="flex min-h-screen flex-col bg-ink-50">
        <Header />
        <main className="relative mx-auto w-full max-w-lg flex-1">{mapView}</main>
        <Footer />
      </div>
    );
  }

  const listInner = (
    <div className={shell ? "px-4 py-4" : "mx-auto w-full max-w-lg flex-1 px-4 py-6"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!shell && <h1 className="text-xl font-semibold">附近岩馆</h1>}
        {shell && <span className="text-sm font-semibold text-ink-900">附近岩馆</span>}
        <GymViewModeToggle mode={viewMode} onChange={handleViewModeChange} />
      </div>
      <p className={shell ? "mt-2 text-xs text-ink-500" : "mt-1 text-sm text-ink-500"}>
        按百度地图驾车耗时排序，在直线 60km 范围内取距离最近的前 5 家岩馆算路，展示 1 小时内可到达的馆，耗时越短越靠前。
        {!user && " 登录后可打卡、关注岩馆。"}
      </p>

      <div className="mt-4 space-y-3">
        {baiduAk ? (
          <BaiduPlaceLocationSearch
            ak={baiduAk}
            keyword={draftKeyword}
            onKeywordChange={setDraftKeyword}
            selectedLocation={selectedLocation}
            disabled={locating}
            onPick={onPlacePick}
          />
        ) : (
          <div className="rounded-xl border border-ink-200 bg-white p-3 text-xs text-ink-600">
            未配置百度地图，无法在页面内搜索地名；请使用下方按钮获取 GPS 定位。
            {selectedLocation && (
              <p className="mt-2 font-medium text-ink-800">当前位置：{selectedLocation.label}</p>
            )}
          </div>
        )}
        <button
          type="button"
          className="btn btn-primary w-full"
          disabled={locating}
          onClick={() => void locate(true)}
        >
          {locating
            ? "定位中…"
            : place
              ? "刷新当前位置（GPS）"
              : "获取我的位置"}
        </button>
      </div>

      {locError && <p className="mt-2 text-sm text-red-600">{locError}</p>}
      {showListLoading && (
        <div className="mt-4">
          <Loading />
        </div>
      )}
      {nearby.isError && !displayNearby && nearbyRateLimitRetrySec == null && (
        <ErrorBlock message={describeApiFailure(nearby.error, "加载失败")} />
      )}
      {nearbyRateLimitRetrySec != null && (
        <p className="mt-2 text-xs text-amber-700">
          {displayNearby
            ? `驾车路线查询过于频繁，已展示上次结果；请 ${nearbyRateLimitRetrySec} 秒后再试。`
            : `驾车路线查询过于频繁，请 ${nearbyRateLimitRetrySec} 秒后再试。`}
        </p>
      )}
      {useDistanceFallbackForCooldown && (
        <p className="mt-2 text-xs text-amber-700">
          位置已刷新，驾车耗时还需 {drivingCooldownSec} 秒后更新；当前先按直线距离展示最近 5 家岩馆。
        </p>
      )}
      {displayNearby?.sort === "distance" &&
        nearbyRateLimitRetrySec == null &&
        !useDistanceFallbackForCooldown && (
        <p className="mt-2 text-xs text-amber-700">
          驾车路线暂不可用，已按直线距离展示附近岩馆。
        </p>
      )}
      {displayNearby?.items.length === 0 &&
        followedGyms.length === 0 &&
        !showListLoading &&
        place && (
        <p className="mt-4 text-sm text-ink-500">
          驾车 1 小时内暂无收录岩馆，可尝试更换位置或稍后再看。
        </p>
      )}
      {user && followedGyms.length > 0 && (
        <section className="mt-4">
          <h2 className="text-sm font-semibold text-ink-900">我的关注</h2>
          <ul className="mt-2 space-y-2">
            {followedGyms.map((gym) => {
              const nearbyItem = nearbyByGymId.get(gym.id);
              return (
                <GymNearbyListItem
                  key={gym.id}
                  gym={gym}
                  isFollowing
                  checkedInToday={nearbyItem?.checked_in_today ?? false}
                  checkedInStatusKnown={nearbyItem != null}
                  nearbyMeta={nearbyItem}
                  deferDrivingProximity={deferRowDrivingProximity || nearbyItem == null}
                  allowImHereAction={nearbyItem?.gym.id === nearestNearbyGymId}
                />
              );
            })}
          </ul>
        </section>
      )}

      {user && followedGyms.length > 0 && nearbyOthers.length > 0 && (
        <h2 className="mt-5 text-sm font-semibold text-ink-900">附近岩馆</h2>
      )}

      <ul className={clsx("space-y-2", user && followedGyms.length > 0 ? "mt-2" : "mt-4")}>
        {nearbyOthers.map((item) => (
          <GymNearbyListItem
            key={item.gym.id}
            gym={item.gym}
            isFollowing={false}
            checkedInToday={item.checked_in_today}
            checkedInStatusKnown
            nearbyMeta={item}
            allowImHereAction={item.gym.id === nearestNearbyGymId}
          />
        ))}
      </ul>

      {!user && (
        <div className="mt-6 rounded-2xl border border-ink-200 bg-white p-4 text-center text-sm text-ink-600">
          <p>登录后可打卡、关注岩馆；约爬计划可在「我的」里进入。</p>
          <Link to="/my?auth=1" className="btn btn-primary mx-auto mt-3 inline-flex">
            去登录
          </Link>
        </div>
      )}

      {user && shell && (
        <p className="mt-6 text-center">
          <Link to="/gyms/new" className="text-sm text-ink-700 underline">
            找不到？创建岩馆
          </Link>
        </p>
      )}
    </div>
  );

  if (shell) {
    return listInner;
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="flex-1">{listInner}</main>
      <Footer />
    </div>
  );
}
