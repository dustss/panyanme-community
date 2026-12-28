import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Header } from "../components/Header";
import { NewRouteEntryLink } from "../components/NewRouteEntryLink";
import { OnboardingBanner } from "../components/OnboardingBanner";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import { ROUTE_LIST_COVER_ASPECT } from "../constants/routeCover";
import { RouteCard } from "../components/RouteCard";
import { BottomSheet } from "../components/BottomSheet";
import { RouteBrowseMobileFilters } from "../components/RouteBrowseMobileFilters";
import { DifficultyFilterChips } from "../components/DifficultyFilterChips";
import { HoldsColorFilterChips } from "../components/HoldsColorFilterChips";
import { getDefaultCityByIp } from "../api/geo";
import { listCities, listGyms } from "../api/gyms";
import { searchRoutes } from "../api/routes";
import { FollowingFeedPanel } from "../components/FollowingFeedPanel";
import { SiteUpdatesFeedPanel } from "../components/SiteUpdatesFeedPanel";
import { NotificationInboxPanel } from "../components/NotificationInboxPanel";
import { useGymContext } from "../context/GymContext";
import { incrementRouteTry, upsertInteraction } from "../api/interactions";
import {
  patchRouteInteractionInListCaches,
  restoreRouteListCacheSnapshots,
} from "../lib/routeQueryCache";
import { describeApiFailure } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { syncOnboardingAfterAction } from "../utils/onboardingSync";
import { SITE_NAME } from "../config/site";
import { DIFFICULTIES, HOLDS_COLORS, type Difficulty, type GymOut, type HoldsColor } from "../types";
import { applySeo, websiteJsonLd } from "../utils/seo";
import {
  hasBrowseLastLocation,
  markRoutesDailyNearestAppliedToday,
  readBrowseLastLocation,
  saveBrowseLastLocation,
  wasRoutesDailyNearestAppliedToday,
} from "../utils/browseLocation";
import {
  readCachedUserPositionForApi,
  requestUserPositionForApi,
  type Coordinates,
  type UserPositionForApi,
} from "../utils/geo";
import { resolveBaiduMapAk } from "../utils/resolveBaiduMapAk";
import { findNearestGym } from "../utils/nearestGym";
import {
  readDailyVisitConfirmedGym,
  readDailyVisitUploadNudgeGymId,
} from "../utils/dailyVisit";
import {
  beginnerFriendlyPath,
  cityGymsPath,
  cityPath,
  difficultyPath,
  guidePath,
  gymPath,
} from "../utils/seoPaths";

type StatusOpt = "active" | "retired";
type CompletionOpt = "completed" | "not_completed";
type BrowseSort = "latest" | "heat" | "nearest";

const STATUS_LABEL: Record<StatusOpt, string> = {
  active: "当前可攀",
  retired: "已下架",
};

const COMPLETION_LABEL: Record<CompletionOpt, string> = {
  completed: "已完成",
  not_completed: "未完成",
};

/**
 * 浏览首页每页固定 9 条，与后端 /routes/search 默认值对齐。
 * 翻页时按需请求下一页，绝不一次性拉取大集合。
 */
const PAGE_SIZE = 9;

interface Filters {
  q: string;
  city: string;
  gym_id: string;
  difficulty: Difficulty[];
  holds_color: HoldsColor | null;
  status: StatusOpt;
  completion: CompletionOpt | null;
  tried: boolean;
  sort: BrowseSort;
  page: number;
}

const DEFAULT_FILTERS: Filters = {
  q: "",
  city: "",
  gym_id: "",
  difficulty: [],
  holds_color: null,
  status: "active",
  completion: null,
  tried: false,
  sort: "latest",
  page: 1,
};

// v5：难度改为分组单选（V0-V1 / V2… / V6+）
const STORAGE_KEY = "browse.filters.v5";

type AutoLocationStatus = "idle" | "locating" | "applied" | "unavailable";

interface AutoLocationState {
  status: AutoLocationStatus;
  message: string | null;
}

const AUTO_LOCATION_IDLE: AutoLocationState = { status: "idle", message: null };

/** 本 tab 会话内已有筛选快照（切换底部 Tab 再回来时不应被「最近岩馆」覆盖） */
function hasSessionBrowseFilters(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEY) != null;
  } catch {
    return true;
  }
}

/** 本会话已有筛选快照，或本地曾记住城市/岩馆（避免 IP 默认覆盖用户上次选择） */
function hasPersistedBrowseFilters(): boolean {
  if (hasSessionBrowseFilters()) return true;
  return hasBrowseLastLocation();
}

/** 当日首次进入线路 Tab 且本会话尚无筛选：才自动定位并默认最近岩馆 */
function shouldShellBootstrapNearestGym(): boolean {
  if (hasSessionBrowseFilters()) return false;
  if (wasRoutesDailyNearestAppliedToday()) return false;
  return true;
}

/** 用户手动保持城市/岩馆等为「全部」且无其它条件（不含 IP 自动填入的城市） */
function isUnfilteredBrowse(f: Filters): boolean {
  return (
    f.q === "" &&
    f.city === "" &&
    f.gym_id === "" &&
    f.difficulty.length === 0 &&
    f.holds_color === null &&
    f.status === "active" &&
    f.completion === null &&
    !f.tried &&
    f.sort === "latest" &&
    f.page === 1
  );
}

function RouteShellValueCard({
  selectedGym,
  city,
  onPickGym,
  onShowHot,
}: {
  selectedGym: GymOut | undefined;
  city: string;
  onPickGym: () => void;
  onShowHot: () => void;
}) {
  const place = selectedGym?.name ?? city ?? "附近岩馆";
  return (
    <section className="mb-3 rounded-2xl border border-ink-200 bg-white p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink-900">今天爬哪条？</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-500">
            先看看 {place} 当前可攀线路；登录后可记录完攀、Try 尝试和分享 Beta。
          </p>
        </div>
        <button
          type="button"
          onClick={onPickGym}
          className="shrink-0 rounded-full border border-ink-200 px-2.5 py-1 text-[11px] font-medium text-ink-700"
        >
          换馆
        </button>
      </div>
      <div className="mt-3 flex gap-2 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button type="button" className="chip shrink-0 px-3 py-1 text-xs" onClick={onShowHot}>
          先看热门
        </button>
        <button type="button" className="chip shrink-0 px-3 py-1 text-xs" onClick={onShowHot}>
          找有 Beta 的线
        </button>
      </div>
    </section>
  );
}

function newShowcaseNonce(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function parseGymCoordinates(gym: GymOut): Coordinates | null {
  if (gym.latitude == null || gym.longitude == null) return null;
  const latitude = Number(gym.latitude);
  const longitude = Number(gym.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function distanceKm(a: Coordinates, b: Coordinates): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(h));
}

function formatDistance(km: number): string {
  if (!Number.isFinite(km)) return "";
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}


function parseSharedFilterSearch(search: string): Partial<Filters> | null {
  const params = new URLSearchParams(search);
  const city = params.get("city")?.trim();
  const gymId = params.get("gym_id")?.trim();
  if (!city && !gymId) return null;
  return {
    ...(city ? { city } : {}),
    ...(gymId ? { gym_id: gymId } : {}),
    page: 1,
  };
}

function parseStoredDifficulty(raw: unknown): Difficulty[] {
  if (typeof raw === "string" && (DIFFICULTIES as readonly string[]).includes(raw)) {
    return [raw as Difficulty];
  }
  if (Array.isArray(raw)) {
    return raw.filter(
      (d): d is Difficulty =>
        typeof d === "string" && (DIFFICULTIES as readonly string[]).includes(d),
    );
  }
  return [];
}

function parseStoredHoldsColor(raw: unknown): HoldsColor | null {
  if (typeof raw === "string" && (HOLDS_COLORS as readonly string[]).includes(raw)) {
    return raw as HoldsColor;
  }
  if (Array.isArray(raw)) {
    const first = raw.find(
      (c): c is HoldsColor =>
        typeof c === "string" && (HOLDS_COLORS as readonly string[]).includes(c),
    );
    return first ?? null;
  }
  return null;
}

/**
 * 筛选状态默认收敛到 sessionStorage；城市/岩馆另写入 localStorage 以便下次打开恢复。
 * 仅允许内部链接用 city/gym_id 作为显式入口：
 * - 不从 URL 回读 q 等自由文本，避免浏览器历史 / 代理日志记录搜索内容；
 * - 同 tab 内刷新或从详情页返回，状态自然恢复，体验和 URL 持久化一致；
 * - 岩馆/挑战/新建成功页跳来的 ?city=&gym_id= 仍能落到正确筛选。
 */
function loadFilters(search = ""): Filters {
  const sharedFilters = parseSharedFilterSearch(search);
  const lastLocation = sharedFilters ? null : readBrowseLastLocation();
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_FILTERS,
        ...(lastLocation
          ? { city: lastLocation.city, gym_id: lastLocation.gym_id }
          : {}),
        ...sharedFilters,
      };
    }
    const parsed = JSON.parse(raw);
    return {
      q: typeof parsed.q === "string" ? parsed.q : "",
      city: sharedFilters?.city ?? (typeof parsed.city === "string" ? parsed.city : ""),
      gym_id: sharedFilters?.gym_id ?? (typeof parsed.gym_id === "string" ? parsed.gym_id : ""),
      difficulty: parseStoredDifficulty(parsed.difficulty),
      holds_color: parseStoredHoldsColor(parsed.holds_color),
      status: parsed.status === "retired" ? "retired" : "active",
      completion:
        parsed.completion === "completed" || parsed.completion === "not_completed"
          ? parsed.completion
          : null,
      tried: parsed.liked === true || parsed.tried === true,
      // 「离我最近」需要用户主动触发定位；刷新/回访时不自动恢复该排序，避免默认申请位置权限。
      sort: parsed.sort === "heat" ? "heat" : "latest",
      page: sharedFilters?.page ?? (typeof parsed.page === "number" && parsed.page >= 1 ? parsed.page : 1),
    };
  } catch {
    const last = sharedFilters ? null : readBrowseLastLocation();
    return {
      ...DEFAULT_FILTERS,
      ...(last ? { city: last.city, gym_id: last.gym_id } : {}),
      ...sharedFilters,
    };
  }
}

function saveFilters(f: Filters) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(f));
  } catch {
    // sessionStorage 不可写（隐私模式 / 配额满）就放弃持久化，不影响功能。
  }
}

function useFilterState(search = "") {
  const [state, setState] = useState<Filters>(() => loadFilters(search));

  useEffect(() => {
    saveFilters(state);
  }, [state]);

  useEffect(() => {
    saveBrowseLastLocation({ city: state.city, gym_id: state.gym_id });
  }, [state.city, state.gym_id]);

  const set = useCallback(
    (next: Partial<Filters>) => {
      setState((prev) => {
        const merged: Filters = { ...prev, ...next };
        // 任何筛选条件变化（除翻页本身）回到第 1 页
        const filterChanged =
          next.q !== undefined ||
          next.city !== undefined ||
          next.gym_id !== undefined ||
          next.difficulty !== undefined ||
          next.holds_color !== undefined ||
          next.status !== undefined ||
          next.completion !== undefined ||
          next.tried !== undefined ||
          next.sort !== undefined;
        if (filterChanged && next.page === undefined) {
          merged.page = 1;
        }
        // 城市变了 -> 清空岩馆联动；若同一次更新显式给了 gym_id，则保留该岩馆选择。
        if (next.city !== undefined && next.city !== prev.city && next.gym_id === undefined) {
          merged.gym_id = "";
        }
        return merged;
      });
    },
    []
  );

  const reset = useCallback(() => {
    setState({ ...DEFAULT_FILTERS });
  }, []);

  return { ...state, set, reset };
}

export function Browse({ shell = false }: { shell?: boolean }) {
  const location = useLocation();
  const f = useFilterState(location.search);
  const qc = useQueryClient();
  const { user, refreshMe } = useAuth();
  const {
    currentGymId,
    currentGym,
    resolving: gymResolving,
    setCurrentGym,
    clearCurrentGym,
    gymPickerNonce,
  } = useGymContext();
  const lastContextGymIdRef = useRef<string | null>(null);
  const currentGymFallbackRef = useRef(currentGym);
  const [shellBootstrapping, setShellBootstrapping] = useState(
    () => shell && shouldShellBootstrapNearestGym(),
  );
  const [searchInput, setSearchInput] = useState(f.q);
  const [completePendingId, setCompletePendingId] = useState<string | null>(null);
  const [citySheet, setCitySheet] = useState(false);
  const [gymSheet, setGymSheet] = useState(false);
  const baiduAk = useMemo(() => resolveBaiduMapAk(), []);
  const [userPosition, setUserPosition] = useState<UserPositionForApi | null>(() =>
    readCachedUserPositionForApi()
  );
  const [autoLocation, setAutoLocation] = useState<AutoLocationState>(AUTO_LOCATION_IDLE);
  const [homeTab, setHomeTab] = useState<"routes" | "feed" | "updates" | "inbox">("routes");
  const nearestSortLocatingRef = useRef(false);
  const hadSavedFiltersRef = useRef(hasPersistedBrowseFilters());
  const ipDefaultAppliedRef = useRef(false);
  const [showcaseNonce, setShowcaseNonce] = useState(newShowcaseNonce);
  const browseUnfiltered = shell ? false : isUnfilteredBrowse(f);

  const newRouteHref = useMemo(() => {
    const base = "/routes/new";
    if (!f.gym_id) return base;
    return `${base}?gym=${encodeURIComponent(f.gym_id)}`;
  }, [f.gym_id]);
  const newRouteLoginHref = `/login?redirect=${encodeURIComponent(newRouteHref)}`;

  useEffect(() => {
    currentGymFallbackRef.current = currentGym;
  }, [currentGym]);

  useEffect(() => {
    void import("../utils/abMeasure").then((m) => m.trackSurfaceVisit("browse"));
  }, []);

  useEffect(() => {
    const sharedFilters = parseSharedFilterSearch(location.search);
    if (!sharedFilters) return;
    f.set(sharedFilters);
  }, [location.search, f.set]);

  // 搜索框文本与已生效搜索词解耦：用户在输入时不会立刻发请求
  useEffect(() => {
    setSearchInput(f.q);
  }, [f.q]);

  useEffect(() => {
    if (!user && (f.completion || f.tried)) {
      f.set({ completion: null, tried: false });
    }
  }, [user, f.completion, f.tried, f]);

  const toggleComplete = useMutation({
    mutationFn: ({ routeId, completed }: { routeId: string; completed: boolean }) =>
      upsertInteraction(routeId, { completed }),
    onMutate: async ({ routeId, completed }) => {
      setCompletePendingId(routeId);
      await qc.cancelQueries({ queryKey: ["routes"] });
      const snapshots = patchRouteInteractionInListCaches(qc, routeId, { completed });
      return { snapshots };
    },
    onSuccess: async (data, { routeId }) => {
      patchRouteInteractionInListCaches(qc, routeId, { completed: data.completed });
      await syncOnboardingAfterAction(qc, refreshMe, data.xp_award);
    },
    onError: (_err, _vars, ctx) => {
      restoreRouteListCacheSnapshots(qc, ctx?.snapshots);
    },
    onSettled: () => {
      setCompletePendingId(null);
    },
  });

  const [tryPendingId, setTryPendingId] = useState<string | null>(null);
  const toggleTry = useMutation({
    mutationFn: ({ routeId }: { routeId: string }) => incrementRouteTry(routeId),
    onMutate: async ({ routeId }) => {
      setTryPendingId(routeId);
      await qc.cancelQueries({ queryKey: ["routes"] });
      const snapshots = patchRouteInteractionInListCaches(qc, routeId, {
        tryIncrement: true,
      });
      return { snapshots };
    },
    onSuccess: async (data, { routeId }) => {
      // 用服务端返回值校正乐观更新（连点时以最后一次响应为准，列表可再 invalidate）
      const snapshots = patchRouteInteractionInListCaches(qc, routeId, {});
      void snapshots;
      qc.setQueriesData<import("../types").RouteListResponse>(
        {
          predicate: (q) =>
            typeof q.queryKey[0] === "string" &&
            ["routes", "gym-routes", "related-routes", "my-routes", "manage-routes"].includes(
              q.queryKey[0] as string
            ),
        },
        (old) => {
          if (!old) return old;
          const patchItems = (items: typeof old.items) =>
            items.map((item) =>
              String(item.id) === String(routeId)
                ? {
                    ...item,
                    try_count: data.route_try_count,
                    my_try_count: data.my_try_count,
                  }
                : item
            );
          return {
            ...old,
            items: patchItems(old.items),
            fallback_items: old.fallback_items
              ? patchItems(old.fallback_items)
              : old.fallback_items,
          };
        }
      );
      await syncOnboardingAfterAction(qc, refreshMe, data.xp_award);
    },
    onError: (_err, _vars, ctx) => {
      restoreRouteListCacheSnapshots(qc, ctx?.snapshots);
    },
    onSettled: () => setTryPendingId(null),
  });

  /** 当日首次打开线路 Tab：仅用已有位置缓存筛选最近一家岩馆；本会话已有筛选则保持用户选择 */
  useEffect(() => {
    if (!shell) {
      setShellBootstrapping(false);
      return;
    }
    if (!shouldShellBootstrapNearestGym()) {
      if (f.gym_id) lastContextGymIdRef.current = f.gym_id;
      setShellBootstrapping(false);
      return;
    }
    let cancelled = false;
    setShellBootstrapping(true);

    (async () => {
      // Initial filtering may reuse a previous user-selected position, never request GPS.
      const position = readCachedUserPositionForApi();
      if (cancelled) return;
      if (position) {
        setUserPosition(position);
      }

      if (!position) {
        const fallbackGym = currentGymFallbackRef.current;
        if (fallbackGym) {
          lastContextGymIdRef.current = fallbackGym.id;
          f.set({
            ...DEFAULT_FILTERS,
            city: fallbackGym.city,
            gym_id: fallbackGym.id,
          });
        }
        if (!cancelled) markRoutesDailyNearestAppliedToday();
        setShellBootstrapping(false);
        return;
      }

      try {
        const gyms = await listGyms();
        if (cancelled) return;

        const confirmedGymId = readDailyVisitConfirmedGym();
        const confirmedGym = confirmedGymId
          ? gyms.find((g) => g.id === confirmedGymId) ?? null
          : null;
        const targetGym = confirmedGym ?? findNearestGym(gyms, position);

        if (targetGym) {
          lastContextGymIdRef.current = targetGym.id;
          f.set({
            ...DEFAULT_FILTERS,
            city: targetGym.city,
            gym_id: targetGym.id,
          });
          if (!confirmedGym) {
            await setCurrentGym(targetGym);
          }
        } else {
          const fallbackGym = currentGymFallbackRef.current;
          if (fallbackGym) {
            lastContextGymIdRef.current = fallbackGym.id;
            f.set({
              ...DEFAULT_FILTERS,
              city: fallbackGym.city,
              gym_id: fallbackGym.id,
            });
          }
        }
      } catch {
        if (!cancelled) {
          const fallbackGym = currentGymFallbackRef.current;
          if (fallbackGym) {
            lastContextGymIdRef.current = fallbackGym.id;
            f.set({
              ...DEFAULT_FILTERS,
              city: fallbackGym.city,
              gym_id: fallbackGym.id,
            });
          }
        }
      } finally {
        if (!cancelled) {
          markRoutesDailyNearestAppliedToday();
          setShellBootstrapping(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // 每次进入线路 Tab（shell 挂载）执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 刻意不在筛选变化时重跑
  }, [shell]);

  /** 关注/打卡等外部切换「当前岩馆」时同步筛选 */
  useEffect(() => {
    if (!shell || !currentGymId || !currentGym) return;
    if (lastContextGymIdRef.current === currentGymId) return;
    lastContextGymIdRef.current = currentGymId;
    f.set({ city: currentGym.city, gym_id: currentGym.id });
  }, [shell, currentGymId, currentGym, f.set]);

  /** 仅顶栏等显式调用 openGymPicker() 时打开岩馆选择器，进入线路 Tab 不自动弹出 */
  useEffect(() => {
    if (!shell || gymPickerNonce === 0) return;
    setGymSheet(true);
  }, [shell, gymPickerNonce]);

  const applyGymFilter = useCallback(
    (gym: GymOut | null) => {
      if (!gym) {
        f.set({ gym_id: "" });
        if (shell) {
          lastContextGymIdRef.current = null;
          clearCurrentGym();
        }
        return;
      }
      lastContextGymIdRef.current = gym.id;
      f.set({ city: gym.city, gym_id: gym.id });
      if (shell) {
        void setCurrentGym(gym);
      }
    },
    [clearCurrentGym, f, shell, setCurrentGym],
  );

  const cities = useQuery({ queryKey: ["cities"], queryFn: listCities });
  const ipDefaultCity = useQuery({
    queryKey: ["geo-default-city"],
    queryFn: getDefaultCityByIp,
    enabled: !hadSavedFiltersRef.current,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const gyms = useQuery({
    queryKey: ["gyms", f.city],
    queryFn: () => listGyms(f.city || undefined),
  });

  useEffect(() => {
    if (!browseUnfiltered) return;
    if (ipDefaultAppliedRef.current) return;
    if (hadSavedFiltersRef.current) return;
    const city = ipDefaultCity.data?.city;
    if (!city) return;
    if (cities.data && !cities.data.includes(city)) return;
    if (!isUnfilteredBrowse(f)) return;
    ipDefaultAppliedRef.current = true;
    f.set({ city });
  }, [browseUnfiltered, cities.data, f, ipDefaultCity.data, f.set]);

  const unfilteredShowcase = useQuery({
    queryKey: ["routes", "unfiltered-showcase", showcaseNonce],
    queryFn: () => searchRoutes({ guest_color_showcase: true, page: 1, page_size: 20 }),
    enabled: browseUnfiltered,
    staleTime: 0,
  });

  const requestNearestSort = useCallback(() => {
    if (userPosition) {
      f.set({ sort: "nearest" });
      return;
    }
    if (nearestSortLocatingRef.current) return;
    const confirmed = window.confirm(
      "为了把距离你最近岩馆的线路排在前面，需要读取一次你的浏览器定位。位置只用于本次排序和距离展示，不会保存到账号或服务器。是否继续？",
    );
    if (!confirmed) {
      setAutoLocation({
        status: "unavailable",
        message: "已取消位置授权，保持当前排序。",
      });
      return;
    }
    nearestSortLocatingRef.current = true;
    setAutoLocation({
      status: "locating",
      message: "正在获取你的位置，用于按最近岩馆排序…",
    });
    requestUserPositionForApi({ enableHighAccuracy: false, baiduAk, userInitiated: true })
      .then((position) => {
        setUserPosition(position);
        f.set({ sort: "nearest" });
        setAutoLocation({
          status: "applied",
          message: "已切换为「离我最近」排序，距离你最近岩馆的线路会排在前面。",
        });
      })
      .catch(() => {
        setAutoLocation({
          status: "unavailable",
          message: "未能获取位置，暂时无法使用「离我最近」排序。",
        });
      })
      .finally(() => {
        nearestSortLocatingRef.current = false;
      });
  }, [baiduAk, f, userPosition]);

  useEffect(() => {
    if (autoLocation.status === "idle") return;
    if (autoLocation.status === "applied" && f.sort !== "nearest") {
      setAutoLocation(AUTO_LOCATION_IDLE);
    }
  }, [autoLocation.status, f.sort]);

  const gymDistances = useMemo(() => {
    if (!userPosition || !gyms.data) return new Map<string, number>();
    const distances = new Map<string, number>();
    for (const gym of gyms.data) {
      const coordinates = parseGymCoordinates(gym);
      if (!coordinates) continue;
      distances.set(gym.id, distanceKm(userPosition, coordinates));
    }
    return distances;
  }, [gyms.data, userPosition]);

  const sortedGyms = useMemo(() => {
    const list = gyms.data ?? [];
    const byName = (a: GymOut, b: GymOut) => a.name.localeCompare(b.name, "zh-Hans-CN");
    if (!userPosition) return [...list].sort(byName);
    return [...list].sort((a, b) => {
      const da = gymDistances.get(a.id);
      const db = gymDistances.get(b.id);
      if (da != null && db != null) return da - db;
      if (da != null) return -1;
      if (db != null) return 1;
      return byName(a, b);
    });
  }, [gyms.data, gymDistances, userPosition]);

  const nearestSortLatitude = f.sort === "nearest" ? userPosition?.latitude : undefined;
  const nearestSortLongitude = f.sort === "nearest" ? userPosition?.longitude : undefined;
  const nearestSortCoordType =
    f.sort === "nearest" ? userPosition?.coordType : undefined;
  const nearestSortReady = nearestSortLatitude != null && nearestSortLongitude != null;

  const queryKey = useMemo(
    () => [
      "routes",
      "search",
      f.q,
      f.city,
      f.gym_id,
      f.difficulty.slice().sort().join(","),
      f.holds_color,
      f.status,
      f.completion,
      f.tried,
      f.sort,
      nearestSortLatitude ?? null,
      nearestSortLongitude ?? null,
      f.page,
    ],
    [
      f.q,
      f.city,
      f.gym_id,
      f.difficulty.slice().sort().join(","),
      f.holds_color,
      f.status,
      f.completion,
      f.tried,
      f.sort,
      nearestSortLatitude,
      nearestSortLongitude,
      nearestSortCoordType,
      f.page,
    ]
  );

  const fetcher = useCallback(
    (page: number) =>
      searchRoutes({
        q: f.q || undefined,
        city: f.city || undefined,
        gym_id: f.gym_id || undefined,
        difficulty: f.difficulty.length ? f.difficulty : undefined,
        holds_color: f.holds_color ? [f.holds_color] : undefined,
        status: f.status,
        completion: user ? f.completion ?? undefined : undefined,
        tried: user && f.tried ? true : undefined,
        sort: f.sort,
        user_latitude: nearestSortLatitude,
        user_longitude: nearestSortLongitude,
        user_coord_type: nearestSortCoordType,
        page,
        page_size: PAGE_SIZE,
      }),
    [
      f.q,
      f.city,
      f.gym_id,
      f.difficulty.slice().sort().join(","),
      f.holds_color,
      f.status,
      f.completion,
      f.tried,
      f.sort,
      nearestSortCoordType,
      user,
      nearestSortLatitude,
      nearestSortLongitude,
    ]
  );

  const routes = useQuery({
    queryKey,
    queryFn: () => fetcher(f.page),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled:
      !browseUnfiltered &&
      (f.sort !== "nearest" || nearestSortReady),
  });

  const routesSettled =
    !browseUnfiltered && !!routes.data && !routes.isFetching && !routes.isError;
  const searchEmpty = routesSettled && routes.data.total === 0;
  const gymFilterEmpty = searchEmpty && !!f.gym_id;
  const dailyUploadNudge =
    shell && gymFilterEmpty && readDailyVisitUploadNudgeGymId() === f.gym_id;
  const fallbackItems =
    searchEmpty && routes.data ? (routes.data.fallback_items ?? []) : [];
  const previewItems = browseUnfiltered
    ? (unfilteredShowcase.data?.items ?? [])
    : searchEmpty && !f.gym_id
      ? fallbackItems
      : routesSettled && (routes.data?.total ?? 0) > 0
        ? routes.data!.items
        : [];
  // 仅首屏无数据时展示全页 Loading；后台 refetch（如互动后）勿卸载列表，避免滚动回顶
  const listLoading = browseUnfiltered ? unfilteredShowcase.isLoading : routes.isLoading;
  const listError = browseUnfiltered ? unfilteredShowcase.error : routes.error;

  const totalPages = useMemo(() => {
    if (!routes.data) return 1;
    return Math.max(1, Math.ceil(routes.data.total / routes.data.page_size));
  }, [routes.data]);

  // 「最多预加载 1 页」：当前页加载完成后，悄悄预取下一页（如果存在）。
  // 不会预取再下一页，避免一次拉太多数据。
  const prefetchedFor = useRef<string | null>(null);
  useEffect(() => {
    if (browseUnfiltered) return;
    if (!routes.data || routes.isFetching) return;
    const nextPage = f.page + 1;
    if (nextPage > totalPages) return;
    const nextKey = JSON.stringify([
      f.q,
      f.city,
      f.gym_id,
      f.difficulty.slice().sort().join(","),
      f.holds_color,
      f.status,
      f.completion,
      f.tried,
      f.sort,
      nearestSortLatitude ?? null,
      nearestSortLongitude ?? null,
      nextPage,
    ]);
    if (prefetchedFor.current === nextKey) return;
    prefetchedFor.current = nextKey;
    qc.prefetchQuery({
      queryKey: [
        "routes",
        f.q,
        f.city,
        f.gym_id,
        f.difficulty,
        f.holds_color,
        f.status,
        f.completion,
        f.tried,
        f.sort,
        nearestSortLatitude ?? null,
        nearestSortLongitude ?? null,
        nextPage,
      ],
      queryFn: () => fetcher(nextPage),
      staleTime: 30_000,
    });
  }, [
    browseUnfiltered,
    routes.data,
    routes.isFetching,
    f,
    totalPages,
    qc,
    fetcher,
    nearestSortLatitude,
    nearestSortLongitude,
  ]);

  const selectedGym = sortedGyms.find((g) => g.id === f.gym_id);
  const activeHomeTab = user ? homeTab : "routes";
  const showRoutesPanel = shell || activeHomeTab === "routes";

  useEffect(() => {
    if (!user && homeTab !== "routes") {
      setHomeTab("routes");
    }
  }, [homeTab, user]);

  useEffect(() => {
    if (!shell && user) {
      if (location.search.includes("view=inbox")) {
        setHomeTab("inbox");
      } else if (location.search.includes("view=updates")) {
        setHomeTab("updates");
      }
    }
  }, [location.search, shell, user]);

  useEffect(() => {
    return applySeo({
      title: SITE_NAME,
      description: "按城市、岩馆、难度浏览室内抱石线路，查看热门岩馆、公开 Beta 与新手友好路线。",
      path: "/",
      jsonLd: [websiteJsonLd()],
    });
  }, []);

  const listGridClass = shell
    ? "grid grid-cols-2 gap-2"
    : "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3";

  const renderRouteCard = (r: (typeof previewItems)[number], idx: number) => (
    <RouteCard
      key={r.id}
      route={r}
      variant={shell ? "compact" : "default"}
      eager={idx < 4}
      showCompleteToggle={!!user}
      completePending={completePendingId === r.id && toggleComplete.isPending}
      onToggleComplete={(routeId, nextCompleted) =>
        toggleComplete.mutate({ routeId, completed: nextCompleted })
      }
      showTryButton={!!user}
      tryPending={tryPendingId === r.id && toggleTry.isPending}
      onTry={(routeId) => toggleTry.mutate({ routeId })}
    />
  );

  const showNewRouteInList =
    !browseUnfiltered &&
    routesSettled &&
    (routes.data?.total ?? 0) > 0 &&
    f.page >= totalPages;

  const newRouteListSubtitle = selectedGym
    ? `上传「${selectedGym.name}」尚未收录的线路`
    : f.city
      ? `上传${f.city}尚未收录的新线路`
      : "上传尚未收录的新线路，帮岩友认线";

  const renderNewRouteCard = () => {
    const href = user ? newRouteHref : newRouteLoginHref;
    const title = user ? "新建线路" : "登录后新建线路";

    if (shell) {
      return (
        <NewRouteEntryLink
          key="new-route-cta"
          to={href}
          pickWallFirst={!!user}
          className="group flex flex-col overflow-hidden rounded-xl border-2 border-dashed border-ink-300 bg-ink-50/80 transition hover:border-ink-900 hover:bg-white hover:shadow-sm"
        >
          <div
            className="flex flex-col items-center justify-center gap-1 px-2 text-center"
            style={{ aspectRatio: 5 / 4 }}
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-ink-900 text-xl text-white transition group-hover:scale-105">
              +
            </span>
            <span className="text-sm font-semibold text-ink-900">{title}</span>
            <span className="text-[10px] leading-snug text-ink-500">{newRouteListSubtitle}</span>
          </div>
        </NewRouteEntryLink>
      );
    }

    return (
      <NewRouteEntryLink
        key="new-route-cta"
        to={href}
        pickWallFirst={!!user}
        className="group overflow-hidden rounded-2xl border-2 border-dashed border-ink-300 bg-ink-50/80 transition hover:border-ink-900 hover:bg-white hover:shadow-sm"
      >
        <div
          className="flex flex-col items-center justify-center gap-2 bg-ink-100/50 px-4 text-center"
          style={{ aspectRatio: ROUTE_LIST_COVER_ASPECT }}
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink-900 text-2xl text-white transition group-hover:scale-105">
            +
          </span>
          <span className="text-base font-semibold text-ink-900">{title}</span>
        </div>
        <div className="px-2.5 pb-2.5 pt-2">
          <p className="text-xs leading-relaxed text-ink-500">{newRouteListSubtitle}</p>
        </div>
      </NewRouteEntryLink>
    );
  };

  const shellNewRouteFab = shell ? (
    <div className="pointer-events-none fixed inset-x-0 top-[max(0.5rem,env(safe-area-inset-top))] z-20 mx-auto flex max-w-lg justify-end p-3">
      {user ? (
        <NewRouteEntryLink
          to={newRouteHref}
          pickWallFirst
          className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-ink-900 text-xl leading-none text-white shadow-lg"
          aria-label="新建线路"
        >
          +
        </NewRouteEntryLink>
      ) : (
        <Link
          to="/my?auth=1"
          className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-ink-900 text-xl leading-none text-white shadow-lg"
          aria-label="登录后新建线路"
        >
          +
        </Link>
      )}
    </div>
  ) : null;

  if (shell && (gymResolving || shellBootstrapping)) {
    return (
      <>
        {shellNewRouteFab}
        <div className="px-4 py-8">
          <Loading />
        </div>
      </>
    );
  }

  return (
    <div className={shell ? "" : "flex min-h-screen flex-col bg-ink-50"}>
      {!shell && (
        <Header
          searchValue={searchInput}
          onSearchChange={setSearchInput}
          onSearchSubmit={(v) => f.set({ q: v })}
        />
      )}
      {shellNewRouteFab}

      <main
        className={
          shell
            ? "px-4 py-4"
            : "mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6"
        }
      >
        {shell && user && (
          <div className="mb-3 pr-14">
            <OnboardingBanner compact />
          </div>
        )}
        {shell && !user && (
          <div className="pr-14">
            <RouteShellValueCard
              selectedGym={selectedGym}
              city={f.city}
              onPickGym={() => setGymSheet(true)}
              onShowHot={() => f.set({ sort: "heat" })}
            />
          </div>
        )}
        {!shell && <OnboardingBanner />}
        {!shell && user && (
          <div className="mb-4 flex gap-2">
            <button
              type="button"
              className={clsx(
                "rounded-lg px-3 py-1.5 text-xs",
                activeHomeTab === "routes" ? "bg-ink-900 text-white" : "border border-ink-200 bg-white"
              )}
              onClick={() => setHomeTab("routes")}
            >
              发现线路
            </button>
            <button
              type="button"
              className={clsx(
                "rounded-lg px-3 py-1.5 text-xs",
                activeHomeTab === "feed" ? "bg-ink-900 text-white" : "border border-ink-200 bg-white"
              )}
              onClick={() => setHomeTab("feed")}
            >
              关注动态
            </button>
            <button
              type="button"
              className={clsx(
                "rounded-lg px-3 py-1.5 text-xs",
                activeHomeTab === "updates" ? "bg-ink-900 text-white" : "border border-ink-200 bg-white"
              )}
              onClick={() => setHomeTab("updates")}
            >
              站点更新
            </button>
            <button
              type="button"
              className={clsx(
                "rounded-lg px-3 py-1.5 text-xs",
                activeHomeTab === "inbox" ? "bg-ink-900 text-white" : "border border-ink-200 bg-white"
              )}
              onClick={() => setHomeTab("inbox")}
            >
              收件箱
            </button>
          </div>
        )}
        {!shell && activeHomeTab === "feed" && user && <FollowingFeedPanel />}
        {!shell && activeHomeTab === "updates" && user && <SiteUpdatesFeedPanel />}
        {!shell && activeHomeTab === "inbox" && user && <NotificationInboxPanel />}
        {showRoutesPanel && (
        <>
        {/* === 桌面端筛选条 === */}
        <div className={shell ? "hidden" : "hidden md:flex flex-wrap items-center gap-3 rounded-2xl border border-ink-200 bg-white p-3"}>
          <div className="flex items-center gap-2">
            <span className="text-xs text-ink-500">城市</span>
            <select
              value={f.city}
              onChange={(e) => f.set({ city: e.target.value })}
              className="input w-32"
            >
              <option value="">全部</option>
              {cities.data?.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-ink-500">岩馆</span>
            <select
              value={f.gym_id}
              onChange={(e) => f.set({ gym_id: e.target.value })}
              className="input w-44"
              disabled={!gyms.data || gyms.data.length === 0}
            >
              <option value="">全部</option>
              {sortedGyms.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                  {gymDistances.has(g.id) ? ` · ${formatDistance(gymDistances.get(g.id) ?? 0)}` : ""}
                </option>
              ))}
            </select>
            {f.gym_id && (
              <Link
                to={selectedGym ? gymPath(selectedGym) : "/"}
                className="text-xs text-ink-700 underline-offset-2 hover:underline"
              >
                岩馆主页
              </Link>
            )}
          </div>
          <div className="flex w-full basis-full flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-xs text-ink-500">难度</span>
              <DifficultyFilterChips
                value={f.difficulty}
                onChange={(difficulty) => f.set({ difficulty })}
                chipClassName="chip px-2 py-0.5 text-[11px]"
              />
            </div>
            <HoldsColorFilterChips
              value={f.holds_color}
              onChange={(holds_color) => f.set({ holds_color })}
              chipClassName="chip px-2 py-0.5"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-ink-500">状态</span>
            <div className="flex overflow-hidden rounded-lg border border-ink-300">
              {(["active", "retired"] as StatusOpt[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => f.set({ status: s })}
                  className={clsx(
                    "px-3 py-1.5 text-xs",
                    f.status === s ? "bg-ink-900 text-white" : "bg-white text-ink-700 hover:bg-ink-50"
                  )}
                >
                  {STATUS_LABEL[s]}
                </button>
              ))}
            </div>
          </div>
          {user && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-ink-500">完成</span>
              <div className="flex overflow-hidden rounded-lg border border-ink-300">
                {(["completed", "not_completed"] as CompletionOpt[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => f.set({ completion: f.completion === c ? null : c })}
                    className={clsx(
                      "px-3 py-1.5 text-xs",
                      f.completion === c
                        ? "bg-ink-900 text-white"
                        : "bg-white text-ink-700 hover:bg-ink-50"
                    )}
                  >
                    {COMPLETION_LABEL[c]}
                  </button>
                ))}
              </div>
            </div>
          )}
          {user && (
            <button
              type="button"
              onClick={() => f.set({ tried: !f.tried })}
              className={clsx(
                "rounded-lg border px-3 py-1.5 text-xs font-medium transition",
                f.tried
                  ? "border-rose-600 bg-rose-600 text-white"
                  : "border-ink-300 bg-white text-ink-700 hover:bg-ink-50"
              )}
            >
              Try 已尝试
            </button>
          )}
        </div>

        <RouteBrowseMobileFilters
          cityLabel={f.city ? `城市: ${f.city}` : "城市"}
          gymLabel={selectedGym ? `岩馆: ${selectedGym.name}` : shell ? "全部岩馆" : "岩馆"}
          cityActive={!!f.city}
          gymActive={!!f.gym_id}
          difficulty={f.difficulty}
          holdsColor={f.holds_color}
          status={f.status}
          completion={f.completion}
          tried={f.tried}
          showUserFilters={!!user}
          onCityClick={() => setCitySheet(true)}
          onGymClick={() => setGymSheet(true)}
          onDifficultyChange={(d) => f.set({ difficulty: d })}
          onHoldsColorChange={(c) => f.set({ holds_color: c })}
          onStatusChange={(s) => f.set({ status: s })}
          onCompletionChange={(c) => f.set({ completion: c })}
          onTriedChange={(v) => f.set({ tried: v })}
        />

        {autoLocation.message && (
          <div
            className={clsx(
              "mt-3 rounded-2xl border px-3 py-2 text-xs",
              autoLocation.status === "applied"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-ink-200 bg-white text-ink-500",
            )}
          >
            {autoLocation.message}
          </div>
        )}
        {browseUnfiltered && (
          <div className="mt-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950">
            <p className="font-medium">先看一批有代表性的线路</p>
            <p className="mt-1 text-xs text-sky-900/90">
              选城市或岩馆后会展示当前可攀线路；暂时不选也可以先看各色岩点随机预览，找到感兴趣的难度、颜色或 Beta 再点进去。
            </p>
          </div>
        )}

        {/* === 计数 + 重置 + 排序 === */}
        <div className="mt-3 flex items-center justify-between text-sm">
          <div className="text-ink-600">
            {browseUnfiltered ? (
              <>
                预览{" "}
                <span className="font-semibold text-ink-900">
                  {unfilteredShowcase.data?.items.length ?? "-"}
                </span>{" "}
                条（未筛选全站）
              </>
            ) : (
              <>
                共 <span className="font-semibold text-ink-900">{routes.data?.total ?? "-"}</span> 条线路
              </>
            )}
            {f.gym_id && (
              <Link
                to={selectedGym ? gymPath(selectedGym) : "/"}
                className="ml-2 text-xs text-ink-700 underline-offset-2 hover:underline"
              >
                岩馆主页
              </Link>
            )}
            <button
              onClick={() => {
                f.reset();
                setShowcaseNonce(newShowcaseNonce());
              }}
              className="ml-3 text-xs text-ink-500 underline-offset-2 hover:underline hover:text-ink-900"
            >
              重置
            </button>
          </div>
          <div className="flex items-center gap-2 text-xs text-ink-500">
            <span>排序</span>
            <select
              value={f.sort}
              onChange={(e) => {
                const nextSort = e.target.value as BrowseSort;
                if (nextSort === "nearest") {
                  requestNearestSort();
                } else {
                  f.set({ sort: nextSort });
                }
              }}
              className="input w-32 py-1.5 text-xs"
            >
              <option value="latest">最新上传</option>
              <option value="heat">热度最高</option>
              <option value="nearest">离我最近</option>
            </select>
          </div>
        </div>

        {/* === 列表 === */}
        <section className="mt-4">
          {listLoading && <Loading />}
          {listError && (
            <ErrorBlock
              message={describeApiFailure(
                listError,
                browseUnfiltered ? "加载预览线路失败" : "加载线路失败",
              )}
            />
          )}
          {!browseUnfiltered && gymFilterEmpty && (
            <div className="rounded-2xl border border-ink-200 bg-white px-4 py-8 text-center">
              <p className="text-base font-semibold text-ink-900">
                {selectedGym ? `${selectedGym.name} 还没有线路` : "当前岩馆还没有线路"}
              </p>
              <p className="mt-2 text-sm leading-6 text-ink-500">
                {dailyUploadNudge
                  ? selectedGym
                    ? `上传一条你在「${selectedGym.name}」喜欢或已完攀的线路，帮岩友认线、开爬吧。`
                    : "上传一条你喜欢或已完攀的线路，帮岩友认线、开爬吧。"
                  : selectedGym
                    ? `附近默认展示这家离你最近的馆。上传一条「${selectedGym.name}」的线路，帮岩友开始攀登吧。`
                    : "上传一条当前岩馆的线路，帮岩友开始攀登吧。"}
              </p>
              {user ? (
                <NewRouteEntryLink to={newRouteHref} className="btn btn-primary mx-auto mt-5 inline-flex min-w-[10rem]">
                  新建线路
                </NewRouteEntryLink>
              ) : (
                <Link
                  to={newRouteLoginHref}
                  className="btn btn-primary mx-auto mt-5 inline-flex min-w-[10rem]"
                >
                  登录后新建线路
                </Link>
              )}
              <button
                type="button"
                onClick={() => setGymSheet(true)}
                className="mt-4 block w-full text-xs text-ink-500 underline-offset-2 hover:underline"
              >
                换一家岩馆看看
              </button>
            </div>
          )}
          {!browseUnfiltered && gymFilterEmpty && fallbackItems.length > 0 && (
            <div className="mt-6">
              <p className="mb-3 text-xs leading-relaxed text-ink-500">
                下方为你随机推荐各色岩点线路各 1 条（刷新页面或调整筛选后会换一批）。
              </p>
              <div className={listGridClass}>
                {fallbackItems.map((r, idx) => renderRouteCard(r, idx))}
              </div>
            </div>
          )}
          {!browseUnfiltered && searchEmpty && !f.gym_id && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              <p className="font-medium">当前筛选结果为空</p>
              <p className="mt-1 text-xs text-amber-900/90">
                可尝试放宽城市、岩馆、难度等条件，或
                <button
                  type="button"
                  onClick={() => {
                    f.reset();
                    setShowcaseNonce(newShowcaseNonce());
                  }}
                  className="mx-1 underline"
                >
                  重置筛选
                </button>
                。
                {user ? (
                  <>
                    {" "}
                    也可
                    <NewRouteEntryLink to={newRouteHref} className="mx-1 font-medium underline">
                      新建线路
                    </NewRouteEntryLink>
                    补充内容。
                  </>
                ) : (
                  <>
                    {" "}
                    想添线可先
                    <Link to={newRouteLoginHref} className="mx-1 font-medium underline">
                      登录后新建线路
                    </Link>
                    。
                  </>
                )}
                下方为你随机推荐各色岩点线路各 1 条（刷新页面或调整筛选后会换一批）。
              </p>
            </div>
          )}
          {!browseUnfiltered && searchEmpty && !f.gym_id && fallbackItems.length > 0 && (
            <div className={clsx("mt-4", listGridClass)}>
              {fallbackItems.map((r, idx) => renderRouteCard(r, idx))}
            </div>
          )}
          {!listLoading && !listError && previewItems.length > 0 && (
            <div
              className={clsx(
                listGridClass,
                !browseUnfiltered && routes.isFetching && "opacity-80 transition-opacity",
              )}
            >
              {previewItems.map((r, idx) => renderRouteCard(r, idx))}
              {showNewRouteInList && renderNewRouteCard()}
            </div>
          )}
        </section>

        {/* === 分页 === */}
        {!browseUnfiltered && routes.data && totalPages > 1 && (
          <div className="mt-6 flex items-center justify-center gap-3 text-sm">
            <button
              onClick={() => f.set({ page: f.page - 1 })}
              disabled={f.page <= 1 || routes.isFetching}
              className="btn"
            >
              上一页
            </button>
            <span className="text-ink-600">
              第 <strong>{f.page}</strong> / {totalPages} 页
            </span>
            <button
              onClick={() => f.set({ page: f.page + 1 })}
              onMouseEnter={() => {
                // 鼠标 hover 即触发预取 -> 真翻页时大概率已命中缓存
                if (f.page >= totalPages) return;
                qc.prefetchQuery({
                  queryKey: [
                    "routes",
                    f.q,
                    f.city,
                    f.gym_id,
                    f.difficulty,
                    f.holds_color,
                    f.status,
                    f.completion,
                    f.sort,
                    nearestSortLatitude ?? null,
                    nearestSortLongitude ?? null,
                    f.page + 1,
                  ],
                  queryFn: () => fetcher(f.page + 1),
                  staleTime: 30_000,
                });
              }}
              disabled={f.page >= totalPages || routes.isFetching}
              className="btn"
            >
              下一页
            </button>
          </div>
        )}

        {!shell && cities.data && cities.data.length > 0 && (
          <section className="mt-8 rounded-3xl border border-ink-200 bg-white p-5">
            <h2 className="text-lg font-semibold text-ink-900">按城市与难度继续探索</h2>
            <p className="mt-2 text-sm leading-6 text-ink-600">
              如果你想从搜索引擎或分享链接进入稳定的公开落地页，可以先从城市页、难度页和新手友好线路页开始。
            </p>

            <div className="mt-5">
              <h3 className="text-sm font-semibold text-ink-800">热门城市</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {cities.data.slice(0, 10).map((city) => (
                  <Link key={city} to={cityPath(city)} className="chip px-3 py-1 text-xs">
                    {city}
                  </Link>
                ))}
                {f.city && (
                  <Link to={cityGymsPath(f.city)} className="chip px-3 py-1 text-xs">
                    {f.city} 全部岩馆
                  </Link>
                )}
              </div>
            </div>

            <div className="mt-6">
              <h3 className="text-sm font-semibold text-ink-800">难度入口</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {DIFFICULTIES.map((difficulty) => (
                  <Link key={difficulty} to={difficultyPath(difficulty)} className="chip px-3 py-1 text-xs">
                    {difficulty}
                  </Link>
                ))}
                <Link to={beginnerFriendlyPath()} className="chip px-3 py-1 text-xs">
                  新手友好
                </Link>
              </div>
            </div>

            <div className="mt-6">
              <h3 className="text-sm font-semibold text-ink-800">入门指南</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to={guidePath("first-time-bouldering")} className="chip px-3 py-1 text-xs">
                  第一次去抱石馆
                </Link>
                <Link to={guidePath("v-grades-explained")} className="chip px-3 py-1 text-xs">
                  V 级难度怎么选
                </Link>
                <Link to={guidePath("how-to-compare-city-gyms")} className="chip px-3 py-1 text-xs">
                  同城岩馆怎么比较
                </Link>
              </div>
            </div>
          </section>
        )}
        </>
        )}
      </main>

      {!shell && <Footer />}

      {/* === 移动端底部抽屉 === */}
      <BottomSheet open={citySheet} onClose={() => setCitySheet(false)} title="选择城市">
        <div className="grid grid-cols-3 gap-2">
          <button
            onClick={() => {
              f.set({ city: "" });
              setCitySheet(false);
            }}
            className={clsx("chip py-2", !f.city && "chip-active")}
          >
            全部
          </button>
          {cities.data?.map((c) => (
            <button
              key={c}
              onClick={() => {
                f.set({ city: c });
                setCitySheet(false);
              }}
              className={clsx("chip py-2", f.city === c && "chip-active")}
            >
              {c}
            </button>
          ))}
        </div>
      </BottomSheet>

      <BottomSheet open={gymSheet} onClose={() => setGymSheet(false)} title="选择岩馆">
        <div className="grid grid-cols-1 gap-2">
          <button
            onClick={() => {
              applyGymFilter(null);
              setGymSheet(false);
            }}
            className={clsx("chip py-2", !f.gym_id && "chip-active")}
          >
            全部岩馆
          </button>
          {sortedGyms.map((g) => {
            const distance = gymDistances.get(g.id);
            return (
              <button
                key={g.id}
                onClick={() => {
                  applyGymFilter(g);
                  setGymSheet(false);
                }}
                className={clsx("chip justify-between py-2 px-3 text-left", f.gym_id === g.id && "chip-active")}
              >
                <span>{g.name}</span>
                <span className="text-[11px] text-ink-400">
                  {distance != null ? `${g.city} · ${formatDistance(distance)}` : g.city}
                </span>
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {!shell && <UnauthCTA />}
    </div>
  );
}

function UnauthCTA() {
  const location = useLocation();
  const redirect = `${location.pathname}${location.search}`;
  const loginTo = `/login?redirect=${encodeURIComponent(redirect)}`;
  const signupTo = `/signup?redirect=${encodeURIComponent(redirect)}`;
  return (
    <p className="mx-auto mt-8 max-w-6xl px-4 pb-12 text-center text-xs text-ink-400">
      想要给线路打卡 / 写感受？
      <Link to={loginTo} className="ml-1 text-ink-700 underline">
        登录
      </Link>
      或
      <Link to={signupTo} className="ml-1 text-ink-700 underline">
        注册
      </Link>
      。
    </p>
  );
}
