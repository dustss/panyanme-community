import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import { RouteCard } from "../components/RouteCard";
import { DifficultyChips } from "../components/DifficultyChips";
import { ShareLinkButton } from "../components/ShareLinkButton";
import { NewRouteEntryLink } from "../components/NewRouteEntryLink";
import { GymCheckInStats } from "../components/GymCheckInStats";
import { GymCheckInButton } from "../components/GymCheckInButton";
import { GymFollowButton } from "../components/GymFollowButton";
import { GymClimbingPlansPanel } from "../components/GymClimbingPlansPanel";
import { AvatarWithFrame } from "../components/AvatarWithFrame";
import { UserDisplayName } from "../components/UserDisplayName";
import { addGymAdmin, getGym, removeGymAdmin } from "../api/gyms";
import { adminListUsers } from "../api/admin";
import { searchRoutes } from "../api/routes";
import { describeApiFailure } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import type { Difficulty } from "../types";
import { applySeo, breadcrumbJsonLd } from "../utils/seo";
import { cityPath, extractUuidPrefix, gymPath, routePath } from "../utils/seoPaths";
import { useGymContext } from "../context/GymContext";
import type { RouteListItem } from "../types";
import { useUserPositionForApi } from "../hooks/useUserPositionForApi";
import { useMpSharePage } from "../hooks/useMpSharePage";
import {
  buildGymNavigationUrl,
  getGymAddressLabel,
  hasPreciseGymLocation,
  openGymNavigation as launchGymNavigation,
} from "../utils/gymNavigation";

const PAGE_SIZE = 9;

type StatusOpt = "all" | "active" | "retired";

const STATUS_LABEL: Record<StatusOpt, string> = {
  all: "全部",
  active: "仅当前可攀",
  retired: "已下架 / 历史线路",
};

export function GymDetail({ shell = false }: { shell?: boolean }) {
  const { gymRef } = useParams<{ gymRef: string }>();
  const navigate = useNavigate();
  const { setCurrentGym } = useGymContext();
  const loc = useLocation();
  const { user, hasRole, refreshMe } = useAuth();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<StatusOpt>("active");
  const [sort, setSort] = useState<"latest" | "heat">("latest");
  const [difficulty, setDifficulty] = useState<Difficulty[]>([]);
  const gymId = useMemo(() => extractUuidPrefix(gymRef), [gymRef]);
  const loginTo = `/login?redirect=${encodeURIComponent(loc.pathname + loc.search)}`;
  const checkInSectionRef = useRef<HTMLElement>(null);

  const gym = useQuery({
    queryKey: ["gym", gymId],
    queryFn: () => getGym(gymId!),
    enabled: !!gymId,
  });

  useMpSharePage(
    gym.data
      ? {
          path: gymPath(gym.data),
          title: `${gym.data.name} · ${gym.data.city} · 攀岩么`,
        }
      : null,
  );

  const [assignUsername, setAssignUsername] = useState("");

  const addAdminMut = useMutation({
    mutationFn: async () => {
      const u = assignUsername.trim();
      if (!u) throw new Error("请输入用户名");
      const res = await adminListUsers(u, "", 1, 20);
      const exact = res.items.find((x) => x.username === u);
      if (!exact) throw new Error("未找到完全匹配的用户名，请核对后重试");
      return addGymAdmin(gymId!, exact.id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gym", gymId] });
      setAssignUsername("");
    },
  });

  const removeAdminMut = useMutation({
    mutationFn: (userId: string) => removeGymAdmin(gymId!, userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gym", gymId] });
    },
  });

  const routes = useQuery({
    queryKey: ["gym-routes", gymId, page, status, sort, difficulty.slice().sort().join(",")],
    queryFn: () =>
      searchRoutes({
        gym_id: gymId || undefined,
        difficulty: difficulty.length ? difficulty : undefined,
        status,
        sort,
        page,
        page_size: PAGE_SIZE,
      }),
    enabled: !!gymId && !!gym.data,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  useEffect(() => {
    setPage(1);
  }, [gymId, status, sort, difficulty]);

  useEffect(() => {
    if (!gym.data) return;
    const canonicalPath = gymPath(gym.data);
    if (window.location.pathname !== canonicalPath) {
      navigate(canonicalPath, { replace: true });
    }
  }, [gym.data, navigate]);

  useEffect(() => {
    if (!gym.data) return;
    const coverImage = routes.data?.items[0]?.image_thumb_url || routes.data?.items[0]?.image_url || null;
    return applySeo({
      title: `${gym.data.name} · ${gym.data.city} · 攀岩线路`,
      description:
        gym.data.description ||
        `${gym.data.city} 室内攀岩馆，查看馆内当前线路、公开 Beta、粉丝数和热门难度入口。`,
      path: gymPath(gym.data),
      image: coverImage,
      jsonLd: [
        breadcrumbJsonLd([
          { name: "首页", path: "/" },
          { name: `${gym.data.city}攀岩`, path: cityPath(gym.data.city) },
          { name: gym.data.name, path: gymPath(gym.data) },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "SportsActivityLocation",
          name: gym.data.name,
          address: gym.data.address || gym.data.city,
          description:
            gym.data.description ||
            `${gym.data.city} 室内攀岩馆，可查看馆内线路与公开 Beta。`,
          image: coverImage || undefined,
        },
      ],
    });
  }, [gym.data, routes.data]);

  const totalPages = useMemo(() => {
    if (!routes.data) return 1;
    return Math.max(1, Math.ceil(routes.data.total / routes.data.page_size));
  }, [routes.data]);

  const canEditGym =
    !!user &&
    (hasRole("admin") ||
      (gym.data != null &&
        (gym.data.created_by.id === user.id || gym.data.viewer_is_gym_admin)));
  const { position: userPosition, refreshPosition } = useUserPositionForApi();
  const gymAddressLabel = gym.data ? getGymAddressLabel(gym.data) : "";
  const gymNavigationUrl = useMemo(
    () => (gym.data ? buildGymNavigationUrl(gym.data, userPosition) : ""),
    [gym.data, userPosition]
  );
  const gymHasPreciseLocation = gym.data ? hasPreciseGymLocation(gym.data) : false;

  const openGymNavigation = useCallback(
    async (e: React.MouseEvent<HTMLAnchorElement>) => {
      e.preventDefault();
      if (!gym.data) return;
      let origin = userPosition;
      if (!origin) {
        origin = await refreshPosition(true);
      }
      launchGymNavigation(gym.data, origin);
    },
    [gym.data, refreshPosition, userPosition]
  );

  const openRouteInTab = (route: RouteListItem) => {
    if (!gym.data) return;
    void setCurrentGym(gym.data).then(() => {
      navigate(routePath(route), { state: { backTarget: "/routes" } });
    });
  };

  const main = (
      <div className={shell ? "px-4 py-4" : "mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6"}>
        <Link
          to={shell ? "/gyms" : "/"}
          className="text-xs text-ink-500 hover:text-ink-900"
        >
          {shell ? "← 返回岩馆" : "← 返回浏览"}
        </Link>

        {gym.isLoading && <Loading />}
        {gym.isError && <ErrorBlock message="岩馆不存在或加载失败" />}

        {gym.data && (
          <>
            <div className="mt-4 flex flex-col gap-4 border-b border-ink-200 pb-6 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-semibold text-ink-900">{gym.data.name}</h1>
                <p className="mt-1 text-sm text-ink-500">
                  {gym.data.city}
                  <span className="mx-2 text-ink-300">·</span>
                  {gym.data.follower_count} 位粉丝
                </p>
                <p className="mt-2 text-sm text-ink-600">
                  {gym.data.address ? "地址" : "位置"}：{gymAddressLabel}
                  {!gymHasPreciseLocation && "（暂无精确坐标，将按名称搜索导航）"}
                </p>
                {gym.data.description && (
                  <p className="mt-3 whitespace-pre-wrap text-sm text-ink-700">{gym.data.description}</p>
                )}
                {gym.data.gym_admins.length > 0 && (
                  <div className="mt-4">
                    <h2 className="text-xs font-semibold text-ink-600">岩馆管理员</h2>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {gym.data.gym_admins.map((a) => (
                        <li key={a.id}>
                          <Link
                            to={`/u/${encodeURIComponent(a.username)}`}
                            className="inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white px-2 py-1 text-xs text-ink-800 hover:border-ink-400"
                          >
                            <AvatarWithFrame
                              src={a.avatar_url}
                              alt=""
                              fallbackLetter={a.nickname}
                              frameKey={a.equipped_avatar_frame_key}
                              sizeClass="h-6 w-6"
                            />
                            <span className="max-w-[10rem] truncate font-medium">
                              <UserDisplayName user={a} />
                            </span>
                            <span className="text-ink-400">@{a.username}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                {user && gym.data.viewer_is_following != null && (
                  <GymFollowButton
                    gymId={gym.data.id}
                    isFollowing={gym.data.viewer_is_following}
                  />
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <a
                    href={gymNavigationUrl}
                    onClick={openGymNavigation}
                    target="_blank"
                    rel="noreferrer"
                    className="btn text-xs"
                  >
                    导航去这里
                  </a>
                  <ShareLinkButton path={gymPath(gym.data)} label="复制岩馆链接" />
                  {user ? (
                    <NewRouteEntryLink
                      to={`/routes/new?gym=${encodeURIComponent(gym.data.id)}`}
                      className="btn btn-primary text-xs"
                    >
                      在此馆上传线路
                    </NewRouteEntryLink>
                  ) : (
                    <Link to={loginTo} className="btn text-xs">
                      登录后上传线路
                    </Link>
                  )}
                  {canEditGym && (
                    <Link to={`/gyms/${gym.data.id}/edit`} className="btn text-xs">
                      编辑岩馆
                    </Link>
                  )}
                </div>
              </div>
            </div>

            <section ref={checkInSectionRef} className="mt-6 grid gap-4 md:grid-cols-2">
              <GymCheckInStats gymId={gym.data.id} />
              {user ? (
                <GymCheckInButton gymId={gym.data.id} />
              ) : (
                <div className="rounded-xl border border-dashed border-ink-300 bg-white p-4 text-sm text-ink-500">
                  <Link to={loginTo} className="underline">
                    登录
                  </Link>
                  后可岩馆打卡；到馆 500 米内另有额外经验奖励。
                </div>
              )}
            </section>

            {gym.data && (
              <section className="mt-6">
                <GymClimbingPlansPanel
                  gymId={gym.data.id}
                  gymName={gym.data.name}
                  onCheckInFocus={() =>
                    checkInSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                  }
                />
              </section>
            )}

            {!user && (
              <p className="mt-4 text-sm text-ink-500">
                <Link to={loginTo} className="underline">
                  登录
                </Link>
                后可关注岩馆，接收该馆线路更新通知。
              </p>
            )}

            {hasRole("admin") && gym.data && (
              <section className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                <h2 className="text-sm font-semibold">站点管理员：指定岩馆管理员</h2>
                <p className="mt-1 text-xs text-amber-900/90">
                  下方列表为当前担任馆务的用户。创建岩馆的用户会自动成为馆务（站点管理员除外）；给暂无线路的岩馆上传首条线路者也会自动成为馆务。你可按精确用户名添加更多馆务，但不能指定站点管理员账号。
                </p>
                <ul className="mt-3 space-y-2">
                  {gym.data.gym_admins.map((a) => (
                    <li
                      key={a.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-white px-3 py-2 text-xs"
                    >
                      <span>
                        {a.nickname} <span className="text-ink-500">@{a.username}</span>
                      </span>
                      <button
                        type="button"
                        className="text-red-700 hover:underline"
                        disabled={removeAdminMut.isPending}
                        onClick={() => {
                          if (window.confirm(`从该馆移除管理员 @${a.username}？`)) {
                            removeAdminMut.mutate(a.id);
                          }
                        }}
                      >
                        移除
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs">
                    <span className="text-amber-900/80">用户登录名（精确匹配）</span>
                    <input
                      className="input py-1.5 text-xs"
                      value={assignUsername}
                      onChange={(e) => setAssignUsername(e.target.value)}
                      placeholder="例如 xiaobai"
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary text-xs"
                    disabled={addAdminMut.isPending}
                    onClick={() => {
                      addAdminMut.mutate(undefined, {
                        onError: (e: unknown) => {
                          const msg = e instanceof Error ? e.message : "添加失败";
                          window.alert(msg);
                        },
                      });
                    }}
                  >
                    {addAdminMut.isPending ? "添加中…" : "添加为岩馆管理员"}
                  </button>
                </div>
              </section>
            )}

            <div className="mt-6 rounded-2xl border border-ink-200 bg-white p-3 md:p-4">
              <div className="flex flex-col gap-4 md:flex-row md:flex-wrap md:items-center md:gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-ink-500">状态</span>
                  <div className="flex overflow-hidden rounded-lg border border-ink-300">
                    {(["active", "all", "retired"] as StatusOpt[]).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setStatus(s)}
                        className={clsx(
                          "px-3 py-1.5 text-xs",
                          status === s
                            ? "bg-ink-900 text-white"
                            : "bg-white text-ink-700 hover:bg-ink-50"
                        )}
                      >
                        {STATUS_LABEL[s]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-ink-500">排序</span>
                  <select
                    value={sort}
                    onChange={(e) => setSort(e.target.value as "latest" | "heat")}
                    className="input w-32 py-1.5 text-xs"
                  >
                    <option value="latest">最新上传</option>
                    <option value="heat">热度最高</option>
                  </select>
                </div>
              </div>
              <div className="mt-4">
                <span className="mb-2 block text-xs text-ink-500">难度（可多选）</span>
                <DifficultyChips value={difficulty} onChange={setDifficulty} />
              </div>
            </div>

            {shell && gym.data && (
              <div className="mt-4">
                <button
                  type="button"
                  className="btn w-full text-sm"
                  onClick={() => {
                    void setCurrentGym(gym.data!).then(() => navigate("/routes"));
                  }}
                >
                  在线路 Tab 查看全部 →
                </button>
              </div>
            )}

            <section className="mt-6">
              {routes.isLoading && <Loading />}
              {routes.isError && (
                <ErrorBlock message={describeApiFailure(routes.error, "加载线路失败")} />
              )}
              {routes.data && routes.data.items.length === 0 && (
                <div className="rounded-2xl border border-dashed border-ink-300 bg-white py-16 text-center text-sm text-ink-500">
                  该筛选条件下暂无线路。
                </div>
              )}
              {routes.data && routes.data.items.length > 0 && (
                <div
                  className={clsx(
                    shell ? "flex flex-col gap-3" : "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3",
                    routes.isFetching && "opacity-80 transition-opacity"
                  )}
                >
                  {routes.data.items.map((r, idx) => (
                    <div
                      key={r.id}
                      className={shell ? "cursor-pointer" : undefined}
                      onClick={
                        shell
                          ? (e) => {
                              const tag = (e.target as HTMLElement).closest("a, button");
                              if (tag && tag !== e.currentTarget) return;
                              openRouteInTab(r);
                            }
                          : undefined
                      }
                      onKeyDown={
                        shell
                          ? (e) => {
                              if (e.key === "Enter") openRouteInTab(r);
                            }
                          : undefined
                      }
                      role={shell ? "button" : undefined}
                      tabIndex={shell ? 0 : undefined}
                    >
                      <RouteCard route={r} eager={idx < 3} />
                    </div>
                  ))}
                </div>
              )}
            </section>

            {routes.data && totalPages > 1 && (
              <div className="mt-6 flex items-center justify-center gap-3 text-sm">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || routes.isFetching}
                  className="btn"
                >
                  上一页
                </button>
                <span className="text-ink-600">
                  第 <strong>{page}</strong> / {totalPages} 页
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page >= totalPages || routes.isFetching}
                  className="btn"
                >
                  下一页
                </button>
              </div>
            )}
          </>
        )}
      </div>
  );

  if (shell) {
    return main;
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="flex-1">{main}</main>
      <Footer />
    </div>
  );
}
