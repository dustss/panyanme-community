import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { getFollowingFeed } from "../api/growth";
import { MyActivityFeed } from "./MyActivityFeed";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { ColorBadge } from "./ColorBadge";
import { FollowButton } from "./FollowButton";
import { Loading, ErrorBlock } from "./Loading";
import { UserDisplayName } from "./UserDisplayName";
import type { FollowingFeedItem, RouteMini } from "../types";
import { gymPath } from "../utils/seoPaths";

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function formatFeedItem(item: FollowingFeedItem): { text: string; href?: string } {
  const p = item.payload ?? {};
  const gymName = typeof p.gym_name === "string" ? p.gym_name : "岩馆";
  const routeTitle =
    typeof p.route_title === "string" && p.route_title.trim()
      ? p.route_title
      : "（未命名线路）";
  const gymId = typeof p.gym_id === "string" ? p.gym_id : undefined;
  const routeId = typeof p.route_id === "string" ? p.route_id : undefined;

  switch (item.kind) {
    case "gym_check_in":
      return {
        text: `在「${gymName}」打卡`,
        href: gymId ? `/gyms/${gymId}` : undefined,
      };
    case "route_completed":
      return {
        text: `完成了「${routeTitle}」`,
        href: routeId ? `/routes/${routeId}` : undefined,
      };
    case "route_tried":
      return {
        text: `尝试了「${routeTitle}」`,
        href: routeId ? `/routes/${routeId}` : undefined,
      };
    case "route_beta":
      return {
        text: `分享了 Beta：「${routeTitle}」`,
        href: routeId ? `/routes/${routeId}` : undefined,
      };
    case "climbing_plan_created": {
      const slot =
        typeof p.time_slot_label === "string" ? p.time_slot_label : "某个时段";
      const planDate = typeof p.plan_date === "string" ? p.plan_date : "";
      return {
        text: `计划在 ${planDate} ${slot} 去「${gymName}」`,
        href: typeof p.plan_id === "string" ? `/plans/${p.plan_id}` : gymId ? `/gyms/${gymId}` : undefined,
      };
    }
    default:
      return { text: item.kind };
  }
}

function SuggestionRouteCard({ route }: { route: RouteMini }) {
  const imageSrc = route.image_thumb_url || route.image_url;
  return (
    <Link
      to={`/routes/${route.id}`}
      className="block rounded-xl border border-ink-200 p-3 hover:border-ink-900"
    >
      <div className="flex items-start gap-3">
        <img
          src={imageSrc}
          alt={route.title || "线路"}
          className="h-14 w-20 rounded object-cover bg-ink-100"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-ink-900 px-1.5 py-0.5 text-white">{route.difficulty}</span>
            {route.holds_color && <ColorBadge color={route.holds_color} />}
          </div>
          <div className="mt-1 truncate text-sm font-semibold text-ink-900">
            {route.title || "（未命名线路）"}
          </div>
          <div className="mt-1 text-xs text-ink-500">
            {route.gym.name} · {route.gym.city}
          </div>
        </div>
      </div>
    </Link>
  );
}

type FeedFilter = "all" | "mine" | `user:${string}`;

export function FollowingFeedPanel({ shell = false }: { shell?: boolean }) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<FeedFilter>(shell ? "mine" : "all");
  const pageSize = 20;
  const feed = useQuery({
    queryKey: ["following-feed", page],
    queryFn: () => getFollowingFeed(page, pageSize),
  });

  const totalPages = useMemo(() => {
    if (!feed.data) return 1;
    return Math.max(1, Math.ceil(feed.data.total / feed.data.page_size));
  }, [feed.data]);

  const hasFollowTargets =
    feed.data && feed.data.following_users.length > 0;
  const isEmptyFeed = feed.data && feed.data.total === 0;

  const filterUsername = filter.startsWith("user:") ? filter.slice(5) : null;

  const chipUsers = useMemo(() => feed.data?.following_users ?? [], [feed.data]);

  return (
    <section className={shell ? "space-y-3" : "mb-6 space-y-4"}>
      {shell && (feed.data || feed.isLoading) && (
        <div className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            className={clsx(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-medium",
              filter === "mine" ? "border-ink-900 bg-ink-900 text-white" : "border-ink-200 bg-white",
            )}
            onClick={() => {
              setFilter("mine");
              setPage(1);
            }}
          >
            我的动态
          </button>
          {chipUsers.map((u) => (
            <button
              key={u.id}
              type="button"
              className={clsx(
                "shrink-0 rounded-full border px-3 py-1 text-xs",
                filter === `user:${u.username}`
                  ? "border-ink-900 bg-ink-900 text-white"
                  : "border-ink-200 bg-white",
              )}
              onClick={() => {
                setFilter(`user:${u.username}`);
                setPage(1);
              }}
            >
              @{u.username}
            </button>
          ))}
        </div>
      )}

      {feed.data && (
          <div className="rounded-2xl border border-ink-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-ink-900">关注的岩友</h2>
            {feed.data.following_users.length === 0 ? (
              <p className="mt-2 text-sm text-ink-500">还没有关注岩友，去岩友主页或留言墙点「关注」即可收录在这里。</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {feed.data.following_users.map((u) => (
                  <li
                    key={u.id}
                    className="flex items-center gap-2 rounded-xl border border-ink-200 px-3 py-2.5"
                  >
                    <Link
                      to={`/u/${encodeURIComponent(u.username)}`}
                      className="flex min-w-0 flex-1 items-center gap-2 hover:opacity-90"
                    >
                      <AvatarWithFrame
                        src={u.avatar_url}
                        alt=""
                        fallbackLetter={u.nickname}
                        frameKey={u.equipped_avatar_frame_key}
                        sizeClass="h-8 w-8"
                      />
                      <span className="min-w-0 flex-1 text-sm font-medium text-ink-900">
                        <UserDisplayName user={u} />
                      </span>
                      <span className="hidden text-xs text-ink-500 sm:inline">@{u.username}</span>
                    </Link>
                    <FollowButton
                      username={u.username}
                      isFollowing
                      followingLabel="取消关注"
                      onFollowingChange={(next) => {
                        if (!next && filter === `user:${u.username}`) {
                          setFilter(shell ? "mine" : "all");
                        }
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
      )}

      {filter === "mine" && shell && <MyActivityFeed pageSize={15} />}

      {filterUsername && shell && (
        <MyActivityFeed username={filterUsername} pageSize={15} />
      )}

      {filter === "all" && feed.isLoading && <Loading />}
      {filter === "all" && feed.isError && <ErrorBlock message="加载关注动态失败" />}

      {filter === "all" && feed.data && (
        <>
          {isEmptyFeed && !hasFollowTargets && (
            <div className="rounded-2xl border border-dashed border-ink-300 bg-white p-4">
              <p className="text-sm text-ink-700">
                关注几位岩友后，下方会按时间展示他们的打卡、完攀与约爬动态。
              </p>
            </div>
          )}

          {isEmptyFeed && hasFollowTargets && (
            <div className="rounded-2xl border border-dashed border-ink-300 bg-white p-4">
              <p className="text-sm text-ink-700">
                已关注 {feed.data.following_user_count} 位岩友，暂时没有新动态。
              </p>
            </div>
          )}
        </>
      )}

      {filter === "all" && feed.data && feed.data.items.length > 0 && (
        <div className="rounded-2xl border border-ink-200 bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink-900">最新动态</h2>
            <span className="text-xs text-ink-500">按时间倒序</span>
          </div>
          <ul className="space-y-3">
            {feed.data.items.map((item) => {
              const { text, href } = formatFeedItem(item);
              const body = (
                <div className="rounded-xl border border-ink-200 p-3 hover:border-ink-900">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.actor && (
                      <Link
                        to={`/u/${encodeURIComponent(item.actor.username)}`}
                        className="flex min-w-0 items-center gap-1.5 rounded-lg hover:bg-ink-50"
                      >
                        <AvatarWithFrame
                          src={item.actor.avatar_url}
                          alt=""
                          fallbackLetter={item.actor.nickname}
                          frameKey={item.actor.equipped_avatar_frame_key}
                          sizeClass="h-6 w-6"
                        />
                        <span className="truncate text-xs font-medium text-ink-800">
                          <UserDisplayName user={item.actor} />
                        </span>
                      </Link>
                    )}
                  </div>
                  {href ? (
                    <Link to={href} className="mt-1.5 block text-sm text-ink-900 hover:underline">
                      {text}
                    </Link>
                  ) : (
                    <p className="mt-1.5 text-sm text-ink-900">{text}</p>
                  )}
                  <p className="mt-0.5 text-xs text-ink-500">{formatWhen(item.occurred_at)}</p>
                </div>
              );
              return <li key={item.id}>{body}</li>;
            })}
          </ul>
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-3 text-sm">
              <button
                type="button"
                className="btn"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                上一页
              </button>
              <span className="text-ink-500">
                第 {page}/{totalPages} 页
              </span>
              <button
                type="button"
                className="btn"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                下一页
              </button>
            </div>
          )}
        </div>
      )}

      {filter === "all" && isEmptyFeed && feed.data?.suggestions && (
        <>
          {feed.data.suggestions.recent_gyms.length > 0 && (
            <div className="rounded-2xl border border-ink-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-ink-900">近期新增岩馆</h3>
              <ul className="mt-3 space-y-2">
                {feed.data.suggestions.recent_gyms.map((gym) => (
                  <li key={gym.id}>
                    <Link
                      to={gymPath(gym)}
                      className="flex items-center justify-between rounded-xl border border-ink-200 px-3 py-2.5 hover:border-ink-900"
                    >
                      <span className="text-sm font-medium text-ink-900">{gym.name}</span>
                      <span className="text-xs text-ink-500">{gym.city}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {feed.data.suggestions.recent_routes.length > 0 && (
            <div className="rounded-2xl border border-ink-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-ink-900">近期新增线路</h3>
              <div className="mt-3 space-y-2">
                {feed.data.suggestions.recent_routes.map((route) => (
                  <SuggestionRouteCard key={route.id} route={route} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
