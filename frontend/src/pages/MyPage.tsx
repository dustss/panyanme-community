import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { Loading, ErrorBlock } from "../components/Loading";
import { getUserProfile } from "../api/users";
import { useAuth } from "../auth/AuthContext";
import { MyProfileHero } from "../components/MyProfileHero";
import { ProfileStatsPanel } from "../components/ProfileStatsPanel";
import { UserActivityCalendar } from "../components/UserActivityCalendar";
import { UserGymVisitsList } from "../components/UserGymVisitsList";
import { OnboardingModal } from "../components/OnboardingModal";
import { OnboardingTasksCard } from "../components/OnboardingBanner";
import { listMyChallenges } from "../api/challenges";
import { listMyAchievements } from "../api/growth";
import { MyClimbingPlansSection } from "../components/MyClimbingPlansSection";
import { ClimbingPlanSuggestionsBanner } from "../components/ClimbingPlanSuggestionsBanner";
import { GuestProfileHero } from "../components/GuestProfileHero";
import { GuestProfileSections } from "../components/GuestProfileSections";
import { InlineAuthPanel } from "../components/InlineAuthPanel";
import { isWechatMiniProgram, requestMiniProgramLogin } from "../utils/wechatEnv";

function MoreEntries() {
  return (
    <section className="grid grid-cols-2 gap-2">
      <Link
        to="/brain"
        className="rounded-2xl border border-ink-200 bg-white px-3 py-3 hover:border-ink-900"
      >
        <p className="text-sm font-semibold text-ink-900">脑攀</p>
        <p className="mt-0.5 text-xs text-ink-500">岩壁题库，过一遍动作</p>
      </Link>
      <Link
        to="/plans"
        className="rounded-2xl border border-ink-200 bg-white px-3 py-3 hover:border-ink-900"
      >
        <p className="text-sm font-semibold text-ink-900">约爬</p>
        <p className="mt-0.5 text-xs text-ink-500">发计划、看同场岩友</p>
      </Link>
    </section>
  );
}

export function MyPage({ shell = false }: { shell?: boolean }) {
  const { user, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const showOnboarding = searchParams.get("onboarding") === "1";
  const [onboardingOpen, setOnboardingOpen] = useState(showOnboarding);
  const [authOpen, setAuthOpen] = useState(
    searchParams.get("auth") === "1" || searchParams.get("auth") === "signup",
  );
  const authDefaultMode = searchParams.get("auth") === "signup" ? "signup" : "login";
  const inMiniProgram = isWechatMiniProgram();

  useEffect(() => {
    if (!inMiniProgram) return;
    const auth = searchParams.get("auth");
    if (authOpen || auth === "1" || auth === "signup") {
      requestMiniProgramLogin({ auto: true });
    }
  }, [authOpen, inMiniProgram, searchParams]);

  const publicStats = useQuery({
    queryKey: ["user-profile", user?.username],
    queryFn: () => getUserProfile(user!.username),
    enabled: !!user?.username,
  });

  const showAdministeredGymTags = user?.role !== "admin";

  const myChallenges = useQuery({
    queryKey: ["my-challenges"],
    queryFn: listMyChallenges,
    enabled: !!user,
  });
  const achievements = useQuery({
    queryKey: ["my-achievements"],
    queryFn: listMyAchievements,
    enabled: !!user,
  });

  useEffect(() => {
    if (showOnboarding) setOnboardingOpen(true);
  }, [showOnboarding]);

  const inner = (
      <div className={shell ? "space-y-4 px-4 py-4" : "mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 py-4 md:space-y-5 md:py-6"}>
        {!shell && <h1 className="text-lg font-semibold text-ink-900">我的</h1>}

        {authLoading && <Loading />}

        {!authLoading && !user && (
          <>
            <GuestProfileHero
              authOpen={authOpen}
              onToggleAuth={() => setAuthOpen((open) => !open)}
            />
            {authOpen && !inMiniProgram && (
              <InlineAuthPanel defaultMode={authDefaultMode} onSuccess={() => setAuthOpen(false)} />
            )}
            {authOpen && inMiniProgram && (
              <p className="rounded-2xl border border-ink-200 bg-white p-4 text-center text-xs text-ink-500">
                正在打开微信登录…
              </p>
            )}
            {shell && <MoreEntries />}
            <GuestProfileSections />
          </>
        )}

        {!authLoading && user && (
          <>
            <MyProfileHero
              publicProfile={publicStats.data ?? null}
              showAdministeredGymTags={showAdministeredGymTags}
            />

            {shell && <MoreEntries />}

            <OnboardingTasksCard
              compact={shell}
              onOpenGuide={() => setOnboardingOpen(true)}
            />

            {publicStats.isLoading && <Loading />}
            {publicStats.isError && (
              <ErrorBlock message="加载统计数据失败" />
            )}
            {publicStats.data && (
              <>
                <ProfileStatsPanel
                  stats={{
                    totalCheckIns: publicStats.data.total_check_ins ?? 0,
                    completed: publicStats.data.routes_completed_count ?? 0,
                    tried: publicStats.data.routes_tried_count ?? 0,
                    routesUploaded: publicStats.data.routes_uploaded_count ?? 0,
                    betaShares: publicStats.data.beta_shares_count ?? 0,
                  }}
                />
                <UserActivityCalendar activity={publicStats.data.completion_activity} />
              </>
            )}

            {achievements.data && achievements.data.length > 0 && (
              <section className="rounded-2xl border border-ink-200 bg-white p-4">
                <h2 className="text-sm font-semibold text-ink-900">成就徽章</h2>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {achievements.data.map((a) => (
                    <li
                      key={a.achievement_key}
                      className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs text-amber-950"
                      title={a.description ?? undefined}
                    >
                      {a.title}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {myChallenges.data && myChallenges.data.items.length > 0 && (
              <section className="rounded-2xl border border-ink-200 bg-white p-4">
                <h2 className="text-sm font-semibold text-ink-900">我的挑战</h2>
                <ul className="mt-2 space-y-2 text-sm">
                  {myChallenges.data.items.map((ch) => (
                    <li key={ch.id}>
                      <Link
                        to={`/gyms/${ch.gym_id}`}
                        className="font-medium text-ink-900 underline"
                      >
                        {ch.title}
                      </Link>
                      {ch.participation && (
                        <span className="ml-2 text-ink-500">
                          {ch.participation.current_value}/{ch.participation.target_value}
                          {ch.participation.completed_at ? " · 已完成" : ""}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {!shell && (
              <>
                <MyClimbingPlansSection />
                <ClimbingPlanSuggestionsBanner />
              </>
            )}

            <UserGymVisitsList username={user.username} />

            {!shell && (
              <p className="text-center text-xs text-ink-500">
                打卡、上传、Beta 等动态请在
                <Link to="/feed" className="mx-1 underline text-ink-800">
                  动态
                </Link>
                Tab 的「我的动态」查看。
              </p>
            )}
          </>
        )}
      </div>
  );

  if (shell) {
    return (
      <>
        {inner}
        <OnboardingModal open={onboardingOpen} onClose={() => setOnboardingOpen(false)} />
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="flex-1">{inner}</main>
      <OnboardingModal open={onboardingOpen} onClose={() => setOnboardingOpen(false)} />
      <Footer />
    </div>
  );
}
