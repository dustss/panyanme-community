import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import { ProfileStatsPanel } from "../components/ProfileStatsPanel";
import { UserActivityCalendar } from "../components/UserActivityCalendar";
import { UserFeedList } from "../components/UserFeedList";
import { getUserProfile, listUserInteractions } from "../api/users";
import { useAuth } from "../auth/AuthContext";
import { SITE_NAME } from "../config/site";
import { ShareLinkButton } from "../components/ShareLinkButton";
import { AvatarWithFrame } from "../components/AvatarWithFrame";
import { UserDisplayName } from "../components/UserDisplayName";
import { FollowButton } from "../components/FollowButton";
import { UserFollowPanel } from "../components/UserFollowPanel";
import { UserGymVisitsList } from "../components/UserGymVisitsList";
import { UserUpcomingPlans } from "../components/UserUpcomingPlans";
import { gymPath } from "../utils/seoPaths";
import { useViewportLayout } from "../hooks/useViewportLayout";

export function UserProfile() {
  const { username } = useParams<{ username: string }>();
  const navigate = useNavigate();
  const layout = useViewportLayout();
  const { user: me } = useAuth();
  const [page, setPage] = useState(1);

  const profile = useQuery({
    queryKey: ["user-profile", username],
    queryFn: () => getUserProfile(username!),
    enabled: !!username,
  });

  const interactions = useQuery({
    queryKey: ["user-profile", username, "interactions", page],
    queryFn: () => listUserInteractions(username!, page, 12),
    enabled: !!username,
  });

  const totalPages = useMemo(() => {
    if (!interactions.data) return 1;
    return Math.max(
      1,
      Math.ceil(interactions.data.total / interactions.data.page_size)
    );
  }, [interactions.data]);

  const isSelf = me?.username === username;

  useEffect(() => {
    if (!profile.data) return;
    document.title = `${profile.data.nickname} (@${profile.data.username})`;
    return () => {
      document.title = SITE_NAME;
    };
  }, [profile.data]);

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 md:py-6">
        {layout === "mobile" ? (
          <button
            type="button"
            className="text-xs text-ink-500 hover:text-ink-900"
            onClick={() => navigate(-1)}
          >
            ← 返回
          </button>
        ) : (
          <Link to="/" className="text-xs text-ink-500 hover:text-ink-900">
            ← 返回浏览
          </Link>
        )}

        {profile.isLoading && <Loading />}
        {profile.isError && <ErrorBlock message="用户不存在或加载失败" />}

        {profile.data && (
          <>
            <div className="mt-4 flex items-start gap-4">
              <div className="shrink-0">
                <AvatarWithFrame
                  src={profile.data.avatar_url}
                  alt=""
                  fallbackLetter={profile.data.nickname}
                  frameKey={profile.data.equipped_avatar_frame_key}
                  sizeClass="h-20 w-20"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
                  <h1 className="text-xl font-semibold">
                    <UserDisplayName user={profile.data} />
                  </h1>
                  {(profile.data.administered_gyms ?? []).map((g) => (
                    <Link
                      key={g.id}
                      to={gymPath(g)}
                      className="inline-flex max-w-full shrink-0 items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-900 hover:border-emerald-400"
                    >
                      <span className="truncate">
                        {g.name}（{g.city}）岩馆管理员
                      </span>
                    </Link>
                  ))}
                </div>
                <p className="mt-1 text-xs text-ink-500">
                  @{profile.data.username}
                  {typeof profile.data.level === "number"
                    ? ` · Lv.${profile.data.level} · ${profile.data.xp_total} XP`
                    : ""}
                </p>
                <UserFollowPanel
                  username={profile.data.username}
                  followerCount={profile.data.follower_count ?? 0}
                  followingCount={profile.data.following_count ?? 0}
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <ShareLinkButton
                    path={`/u/${encodeURIComponent(profile.data.username)}`}
                    label="复制主页链接"
                  />
                  {isSelf && (
                    <Link to="/my" className="text-xs underline text-ink-700">
                      编辑资料
                    </Link>
                  )}
                  {!isSelf && me && (
                    <FollowButton
                      username={profile.data.username}
                      isFollowing={profile.data.viewer_is_following === true}
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <ProfileStatsPanel
                stats={{
                  totalCheckIns: profile.data.total_check_ins ?? 0,
                  completed: profile.data.routes_completed_count ?? 0,
                  tried: profile.data.routes_tried_count ?? 0,
                  routesUploaded: profile.data.routes_uploaded_count ?? 0,
                  betaShares: profile.data.beta_shares_count ?? 0,
                }}
              />
              <UserActivityCalendar activity={profile.data.completion_activity} />
            </div>

            <section className="mt-6 rounded-2xl border border-ink-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-ink-900">自我介绍</h2>
              {profile.data.bio?.trim() ? (
                <p className="mt-2 whitespace-pre-wrap text-sm text-ink-800">
                  {profile.data.bio}
                </p>
              ) : (
                <p className="mt-2 text-sm text-ink-500">暂无介绍。</p>
              )}
            </section>

            <UserUpcomingPlans username={profile.data.username} />

            <div className="mt-6">
              <UserGymVisitsList username={profile.data.username} />
            </div>

            <section className="mt-6 rounded-2xl border border-ink-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink-900">互动记录</h2>
                <span className="text-xs text-ink-500">按时间倒序</span>
              </div>
              {interactions.isLoading && <Loading />}
              {interactions.isError && <ErrorBlock message="加载互动记录失败" />}
              {interactions.data && interactions.data.items.length === 0 && (
                <p className="text-sm text-ink-500">暂无互动或打卡记录。</p>
              )}
              {interactions.data && interactions.data.items.length > 0 && (
                <UserFeedList items={interactions.data.items} preferThumb />
              )}
              {interactions.data && totalPages > 1 && (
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
            </section>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
